"""Fits the Hybrid AI value and policy nets on the GPU. train-hybrid.js calls it:  python train_gpu.py rows.json net.json [--hidden 128] [--epochs 200]
    python train_gpu.py --check     verifies that CUDA really works, then exits

rows.json = [[features, shapedValue, actionFeatures, searchDistribution, chosenAction, legalMask, terminalOutcome], ...].
Value targets are normalized to [-1, 1]. The policy combines search-target distillation with a clipped-advantage policy-gradient term.
Standardisation is folded into each first layer. Output: {"layers": [...], "policy": {"layers": [...]}}.
"""
import argparse, json, sys, time
from collections import Counter
import torch
from torch import nn

ap = argparse.ArgumentParser(
    description="Fit the Hybrid AI value and policy networks, or serve batched neural inference.",
    epilog="For complete self-play, league, and resume options, run: node scripts/train-hybrid.js --help",
    formatter_class=argparse.ArgumentDefaultsHelpFormatter,
)
ap.add_argument("rows", nargs="?", help="JSON file containing battle-derived training positions")
ap.add_argument("out", nargs="?", help="path for the fitted network JSON")
ap.add_argument("--hidden", type=int, default=128, help="hidden units in each network layer")
ap.add_argument("--epochs", type=int, default=60, help="maximum value-network epochs; policy fitting uses at least 20 or one quarter")
ap.add_argument("--batch-size", type=int, default=4096, help="CUDA mini-batch size; reduce if GPU memory is limited")
ap.add_argument("--patience", type=int, default=10, help="early-stop after this many epochs without validation improvement; 0 disables")
ap.add_argument("--cpu", action="store_true", help="fit on the CPU instead of CUDA (diagnostics only)")
ap.add_argument("--check", action="store_true", help="verify that PyTorch can execute a CUDA operation, then exit")
ap.add_argument("--serve", action="store_true", help="serve batched inference requests over JSON lines (used by the trainer)")
args = ap.parse_args()

if args.cpu:
    dev = "cpu"
elif torch.cuda.is_available():
    dev = "cuda"
    torch.ones(8, 8, device=dev).matmul(torch.ones(8, 8, device=dev)).sum().item()  # fails here if the build does not support the card
    print(f"[CUDA] Using {torch.cuda.get_device_name(0)}", file=sys.stderr if args.serve else sys.stdout, flush=True)
else:
    sys.exit("PyTorch cannot see a CUDA GPU. Install the CUDA build from pytorch.org.")
if args.check:
    sys.exit(0)

if args.serve:
    models = {}
    print("[CUDA] Batched inference service ready", file=sys.stderr, flush=True)
    for line in sys.stdin:
        request = json.loads(line)
        try:
            model_id = request["modelId"]
            if model_id not in models:
                models[model_id] = [
                    (torch.tensor(layer["w"], dtype=torch.float32, device=dev), torch.tensor(layer["b"], dtype=torch.float32, device=dev))
                    for layer in request["layers"]
                ]
            x = torch.tensor(request["features"], dtype=torch.float32, device=dev)
            with torch.inference_mode():
                for index, (weight, bias) in enumerate(models[model_id]):
                    x = torch.nn.functional.linear(x, weight, bias)
                    if index < len(models[model_id]) - 1:
                        x = torch.relu(x)
            response = {"id": request["id"], "values": x.squeeze(-1).cpu().tolist()}
        except Exception as error:
            response = {"id": request.get("id"), "error": str(error)}
        print(json.dumps(response), flush=True)
    sys.exit(0)

torch.manual_seed(1)
if dev == "cuda":
    torch.backends.cuda.matmul.allow_tf32 = True
    torch.backends.cudnn.allow_tf32 = True
t0 = time.time()
rows = json.load(open(args.rows))
h = args.hidden
batch_size = max(1, args.batch_size)


def balanced_weights(records):
    teams = [row[7] for row in records if len(row) > 7 and isinstance(row[7], str)]
    counts = Counter(teams)
    weights = [1.0 / counts[row[7]] if len(row) > 7 and row[7] in counts else 1.0 for row in records]
    weights = torch.tensor(weights, dtype=torch.float32, device=dev)
    return weights / weights.mean().clamp_min(1e-8)


def make(n_in):
    return nn.Sequential(nn.Linear(n_in, h), nn.ReLU(), nn.Linear(h, h), nn.ReLU(), nn.Linear(h, 1)).to(dev)


def scale(v):
    mean, std = v.mean(0), v.std(0, unbiased=False)
    return mean, torch.where(std > 1e-6, std, torch.ones_like(std))


def export(net, mean, std):
    out = []
    for i, m in enumerate(m for m in net if isinstance(m, nn.Linear)):
        w, b = m.weight.detach().clone(), m.bias.detach().clone()
        if i == 0:
            b = b - (w * (mean / std)).sum(1)
            w = w / std
        out.append({"w": w.cpu().tolist(), "b": b.cpu().tolist()})
    return out


def fit(net, n, loss_of, epochs, label):
    order = torch.randperm(n, device=dev)
    cut = max(1, int(n * 0.9))
    train, held = order[:cut], order[cut:]
    if len(held) == 0:
        held = train
    opt = torch.optim.AdamW(net.parameters(), lr=3e-3, weight_decay=1e-2)
    best, state, best_epoch = float("inf"), None, -1
    progress_every = max(1, (epochs + 9) // 10)
    started = time.perf_counter()
    tag = "VALUE NET" if label.startswith("value") else "POLICY NET"
    print(f"\n[{tag}] Training on {dev.upper()} | {len(train)} train positions | {len(held)} validation positions | up to {epochs} epochs", flush=True)
    for epoch in range(epochs):
        for batch in train[torch.randperm(len(train), device=dev)].split(batch_size):
            opt.zero_grad()
            loss_of(batch).backward()
            opt.step()
        with torch.no_grad():
            loss = loss_of(held).item()
        if loss < best:
            best, best_epoch, state = loss, epoch, {k: v.clone() for k, v in net.state_dict().items()}
        elif args.patience > 0 and epoch - best_epoch >= args.patience:
            break
        if epoch == 0 or (epoch + 1) % progress_every == 0 or epoch + 1 == epochs:
            print(f"[{tag}] Epoch {epoch + 1}/{epochs} | validation loss {loss:.4f} | best {best:.4f} | {time.perf_counter() - started:.1f}s", flush=True)
    net.load_state_dict(state)
    print(f"[{tag}] Best validation loss {best:.4f} at epoch {best_epoch + 1}", flush=True)
    return held


x = torch.tensor([r[0] for r in rows], dtype=torch.float32, device=dev)
y = torch.tensor([[max(-1.0, min(1.0, r[1]))] for r in rows], dtype=torch.float32, device=dev)
row_weights = balanced_weights(rows)
print(f"\n[GPU FIT] {len(rows)} battle decisions | {len(set(row[7] for row in rows if len(row) > 7 and isinstance(row[7], str)))} teams | device {dev} | batch {batch_size}", flush=True)
mean, std = scale(x)
xs = (x - mean) / std
value = make(x.shape[1])
def value_loss(b):
    losses = (value(xs[b]) - y[b]).square().squeeze(-1)
    return (losses * row_weights[b]).sum() / row_weights[b].sum().clamp_min(1e-8)


value_held = fit(value, len(rows), value_loss, args.epochs, "value (squared error)")
with torch.no_grad():
    predictions = value(xs[value_held]).squeeze(-1)
    held_mae = (predictions - y[value_held].squeeze(-1)).abs().mean().item()
    outcomes = torch.tensor([rows[i][6] if len(rows[i]) > 6 else rows[i][1] for i in value_held.tolist()], dtype=torch.float32, device=dev)
    resolved = outcomes != 0
    win_accuracy = ((predictions[resolved] >= 0) == (outcomes[resolved] > 0)).float().mean().item() if resolved.any() else float("nan")
win_score = f"{100 * win_accuracy:.1f}%" if resolved.any() else "n/a"
print(f"[VALUE NET] Validation MAE {held_mae:.3f} | win/loss prediction {win_score}", flush=True)
result = {"layers": export(value, mean, std)}

pol = [r for r in rows if len(r) > 3 and r[2]]
if pol:
    k, na = max(len(r[2]) for r in pol), len(pol[0][2][0])
    pad = lambda a, fill: a + [fill] * (k - len(a))
    acts = torch.tensor([pad(r[2], [0.0] * na) for r in pol], dtype=torch.float32, device=dev)
    pi = torch.tensor([pad(r[3], 0.0) for r in pol], dtype=torch.float32, device=dev)
    mask = torch.tensor([pad(r[5] if len(r) > 5 and r[5] else [1] * len(r[2]), 0) for r in pol], dtype=torch.bool, device=dev)
    px = torch.tensor([r[0] for r in pol], dtype=torch.float32, device=dev)
    inp = torch.cat([px[:, None, :].expand(-1, k, -1), acts], 2)
    pm, ps = scale(inp[mask])
    inp = (inp - pm) / ps
    policy = make(inp.shape[2])
    chosen = torch.tensor([r[4] if len(r) > 4 and isinstance(r[4], int) else -1 for r in pol], dtype=torch.long, device=dev)
    returns = torch.tensor([max(-1.0, min(1.0, r[1])) for r in pol], dtype=torch.float32, device=dev)
    advantages = (returns - returns.mean()) / returns.std(unbiased=False).clamp_min(0.1)
    advantages = advantages.clamp(-2, 2)
    policy_weights = balanced_weights(pol)

    def logp(b):
        return policy(inp[b]).squeeze(-1).masked_fill(~mask[b], -1e9).log_softmax(1)

    def policy_loss(b):
        probs = logp(b)
        per_row = -(pi[b] * probs).sum(1)
        valid = (chosen[b] >= 0) & (chosen[b] < k)
        valid &= mask[b].gather(1, chosen[b].clamp(0, k - 1)[:, None]).squeeze(1)
        if valid.any():
            per_row[valid] -= 0.1 * advantages[b][valid] * probs[valid].gather(1, chosen[b][valid, None]).squeeze(1)
        return (per_row * policy_weights[b]).sum() / policy_weights[b].sum().clamp_min(1e-8)

    held = fit(policy, len(pol), policy_loss, max(20, args.epochs // 4), "policy (search distillation + policy gradient)")
    with torch.no_grad():
        agree = (logp(held).argmax(1) == pi[held].argmax(1)).float().mean().item()
    print(f"[POLICY NET] Matches search's top action on {100 * agree:.1f}% of held-out positions", flush=True)
    result["policy"] = {"layers": export(policy, pm, ps)}

json.dump(result, open(args.out, "w"))
print(f"\n[GPU FIT COMPLETE] {len(rows)} positions | {x.shape[1]} features | {time.time() - t0:.1f}s | saved {args.out}", flush=True)
