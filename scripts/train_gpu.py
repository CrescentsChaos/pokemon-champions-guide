"""Fits the Hybrid AI value and policy nets on the GPU. train-hybrid.js calls it:  python train_gpu.py rows.json net.json [--hidden 128] [--epochs 200]
    python train_gpu.py --check     verifies that CUDA really works, then exits

rows.json = [[features, outcome, actionFeatures, searchDistribution], ...] (the last two are optional).
Value net: features -> outcome. Policy net: features + one action's features -> a logit, softmax over the position's candidate actions.
The two are separate nets. Standardisation is folded into each first layer. Output: {"layers": [...], "policy": {"layers": [...]}}.
"""
import argparse, json, sys, time
import torch
from torch import nn

ap = argparse.ArgumentParser()
ap.add_argument("rows", nargs="?")
ap.add_argument("out", nargs="?")
ap.add_argument("--hidden", type=int, default=128)
ap.add_argument("--epochs", type=int, default=200)
ap.add_argument("--cpu", action="store_true", help="fit on the CPU (for testing the script)")
ap.add_argument("--check", action="store_true")
args = ap.parse_args()

if args.cpu:
    dev = "cpu"
elif torch.cuda.is_available():
    dev = "cuda"
    torch.ones(8, 8, device=dev).matmul(torch.ones(8, 8, device=dev)).sum().item()  # fails here if the build does not support the card
    print("training on", torch.cuda.get_device_name(0), flush=True)
else:
    sys.exit("PyTorch cannot see a CUDA GPU. Install the CUDA build from pytorch.org.")
if args.check:
    sys.exit(0)

torch.manual_seed(1)
t0 = time.time()
rows = json.load(open(args.rows))
h = args.hidden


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
    best, state = float("inf"), None
    for _ in range(epochs):
        for batch in train[torch.randperm(len(train), device=dev)].split(256):
            opt.zero_grad()
            loss_of(batch).backward()
            opt.step()
        with torch.no_grad():
            loss = loss_of(held).item()
        if loss < best:
            best, state = loss, {k: v.clone() for k, v in net.state_dict().items()}
    net.load_state_dict(state)
    print(label, "held-out loss", round(best, 3), flush=True)
    return held


x = torch.tensor([r[0] for r in rows], dtype=torch.float32, device=dev)
y = torch.tensor([[r[1]] for r in rows], dtype=torch.float32, device=dev)
mean, std = scale(x)
xs = (x - mean) / std
value = make(x.shape[1])
fit(value, len(rows), lambda b: nn.functional.mse_loss(value(xs[b]), y[b]), args.epochs, "value (squared error)")
result = {"layers": export(value, mean, std)}

pol = [r for r in rows if len(r) > 3 and r[2]]
if pol:
    k, na = max(len(r[2]) for r in pol), len(pol[0][2][0])
    pad = lambda a, fill: a + [fill] * (k - len(a))
    acts = torch.tensor([pad(r[2], [0.0] * na) for r in pol], dtype=torch.float32, device=dev)
    pi = torch.tensor([pad(r[3], 0.0) for r in pol], dtype=torch.float32, device=dev)
    mask = torch.tensor([pad([1] * len(r[2]), 0) for r in pol], dtype=torch.bool, device=dev)
    px = torch.tensor([r[0] for r in pol], dtype=torch.float32, device=dev)
    inp = torch.cat([px[:, None, :].expand(-1, k, -1), acts], 2)
    pm, ps = scale(inp[mask])
    inp = (inp - pm) / ps
    policy = make(inp.shape[2])

    def logp(b):
        return policy(inp[b]).squeeze(-1).masked_fill(~mask[b], -1e9).log_softmax(1)

    held = fit(policy, len(pol), lambda b: -(pi[b] * logp(b)).sum(1).mean(), max(20, args.epochs // 4), "policy (cross-entropy)")
    with torch.no_grad():
        agree = (logp(held).argmax(1) == pi[held].argmax(1)).float().mean().item()
    print("policy picks the search's top action on", round(100 * agree, 1), "% of held-out positions")
    result["policy"] = {"layers": export(policy, pm, ps)}

json.dump(result, open(args.out, "w"))
print("rows", len(rows), "features", x.shape[1], "fit took", round(time.time() - t0, 1), "s")
