"""Fits the Hybrid AI value net on the GPU. Called by train-hybrid.js --gpu."""
import json, sys
import torch
from torch import nn

if not torch.cuda.is_available():
    sys.exit("PyTorch cannot see a CUDA GPU. Install the CUDA build from pytorch.org, or run without --gpu.")
print("training on", torch.cuda.get_device_name(0))

rows = json.load(open(sys.argv[1]))
x = torch.tensor([r[0] for r in rows], dtype=torch.float32, device="cuda")
y = torch.tensor([[r[1]] for r in rows], dtype=torch.float32, device="cuda")
order = torch.randperm(len(x), device="cuda")
cut = int(len(x) * 0.9)
train, held = order[:cut], order[cut:]

net = nn.Sequential(nn.Linear(5, 32), nn.ReLU(), nn.Linear(32, 32), nn.ReLU(), nn.Linear(32, 1)).cuda()
opt = torch.optim.AdamW(net.parameters(), lr=3e-3, weight_decay=1e-2)
best, state = float("inf"), None
for epoch in range(200):
    for batch in train[torch.randperm(len(train), device="cuda")].split(256):
        opt.zero_grad()
        nn.functional.mse_loss(net(x[batch]), y[batch]).backward()
        opt.step()
    with torch.no_grad():
        loss = nn.functional.mse_loss(net(x[held]), y[held]).item()
    if loss < best:
        best, state = loss, {k: v.clone() for k, v in net.state_dict().items()}

net.load_state_dict(state)
print("held-out error", round(best, 3))
layers = [{"w": m.weight.tolist(), "b": m.bias.tolist()} for m in net if isinstance(m, nn.Linear)]
json.dump({"layers": layers}, open(sys.argv[2], "w"))
