"""Fits the Hybrid AI value net on the GPU. Called by train-hybrid.js --gpu:  python train_gpu.py rows.json net.json [--hidden 32] [--epochs 200] [--cpu]

rows.json = [[[features...], target], ...]; the feature count is read from the data, so it follows searchWorker.features() (19 now, 5 before).
Same recipe as scripts/lib/fit-net.js: features are standardised for the fit and the standardisation is folded into the first layer, so the written net reads the
raw features; 10% of the rows are held out to pick the best epoch. Output: {"layers": [{"w": ..., "b": ...}, ...]} (two hidden layers of --hidden units).
"""
import argparse, json, sys
import torch
from torch import nn

ap = argparse.ArgumentParser()
ap.add_argument("rows")
ap.add_argument("out")
ap.add_argument("--hidden", type=int, default=32)
ap.add_argument("--epochs", type=int, default=200)
ap.add_argument("--cpu", action="store_true", help="fit on the CPU (slow; for checking the script without a GPU)")
args = ap.parse_args()

if args.cpu:
    dev = "cpu"
elif torch.cuda.is_available():
    dev = "cuda"
    print("training on", torch.cuda.get_device_name(0))
else:
    sys.exit("PyTorch cannot see a CUDA GPU. Install the CUDA build from pytorch.org, or run without --gpu (or pass --cpu).")

torch.manual_seed(1)
rows = json.load(open(args.rows))
x = torch.tensor([r[0] for r in rows], dtype=torch.float32, device=dev)
y = torch.tensor([[r[1]] for r in rows], dtype=torch.float32, device=dev)
n_in = x.shape[1]
mean = x.mean(0)
std = x.std(0)
std = torch.where(std > 1e-6, std, torch.ones_like(std))  # a feature that never varies is passed through unscaled
xs = (x - mean) / std

order = torch.randperm(len(xs), device=dev)
cut = max(1, int(len(xs) * 0.9))
train, held = order[:cut], order[cut:]
if len(held) == 0:
    held = train

h = args.hidden
net = nn.Sequential(nn.Linear(n_in, h), nn.ReLU(), nn.Linear(h, h), nn.ReLU(), nn.Linear(h, 1)).to(dev)
opt = torch.optim.AdamW(net.parameters(), lr=3e-3, weight_decay=1e-2)
best, state = float("inf"), None
for epoch in range(args.epochs):
    for batch in train[torch.randperm(len(train), device=dev)].split(256):
        opt.zero_grad()
        nn.functional.mse_loss(net(xs[batch]), y[batch]).backward()
        opt.step()
    with torch.no_grad():
        loss = nn.functional.mse_loss(net(xs[held]), y[held]).item()
    if loss < best:
        best, state = loss, {k: v.clone() for k, v in net.state_dict().items()}

net.load_state_dict(state)
with torch.no_grad():
    base = ((y[held] - y[train].mean()) ** 2).mean().item()
print("rows", len(rows), "features", n_in, "held-out error", round(best, 3), "(predicting the average outcome: %s)" % round(base, 3))

layers = [m for m in net if isinstance(m, nn.Linear)]
out = []
for i, m in enumerate(layers):
    w, b = m.weight.detach().clone(), m.bias.detach().clone()
    if i == 0:  # fold the standardisation into layer 0: w' = w / std, b' = b - sum(w * mean / std)
        b = b - (w * (mean / std)).sum(1)
        w = w / std
    out.append({"w": w.cpu().tolist(), "b": b.cpu().tolist()})
json.dump({"layers": out}, open(args.out, "w"))
