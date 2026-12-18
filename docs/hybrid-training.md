# Hybrid AI training guide

The trainer learns from battle decisions recorded during self-play across the
legal teams in `assets/best_teams.json`. Each round collects games, fits value
and policy networks from recent replay data, then tests the candidate against
the current best on a reserved subset of team matchups. Because self-play draws
from the full roster pool, those gate teams may also appear in training battles;
the gate is not a guarantee of performance on never-seen teams. A candidate is
promoted only when it passes both the score and confidence thresholds.

## Before you start

From the repository root:

```powershell
node scripts\train-hybrid.js --help
python scripts\train_gpu.py --check
```

The first command lists every trainer option. The second confirms that the
selected Python environment has a working CUDA-enabled PyTorch. The trainer
also performs this check before it starts collecting battles. If Python is not
on `PATH`, set `PYTHON` to the desired Python executable before launching the
trainer. For example:

```powershell
$env:PYTHON = "C:\Path\To\Python\python.exe"
node scripts\train-hybrid.js --rounds 5 --games 400
```

On a CUDA-capable system, the default mode uses CUDA for network fitting and
batched neural-network scoring during search. The battle simulator and most
search mechanics still run in JavaScript on the CPU; `--jobs` controls battle
worker parallelism. `--cpu` deliberately moves fitting and neural scoring to
CPU and is mainly useful for diagnostics; CPU fitting trains the value net and
retains the current policy net.

## Suggested workflows

### Safe first run

Run a short experiment without changing the shipped model:

```powershell
node scripts\train-hybrid.js --rounds 2 --games 200 --no-write
```

The run directory (`training` by default) stores battle shards, replay data,
candidate networks, league results, and `best.json`. Review the terminal
integrity checks and held-out results before doing a longer run.

### Longer run

```powershell
node scripts\train-hybrid.js --rounds 8 --games 600 --gate-blocks 60
```

If you need to stop, `--time-limit 900` asks the trainer to stop near 15 minutes.
Collection saves at the end of a shard (up to 10 new games per worker); league
tests save after each block. Rerun the same command with the same `--dir` to
continue. Completed shards and blocks are resumed rather than replayed.

### GPU tuning tips

- Check `--help` first and keep a copy of the exact command and `--seed` used
  for each experiment.
- If CUDA reports out-of-memory, lower `--batch-size` first (for example, to
  `2048` or `1024`). Lower `--hidden` if fitting still needs less VRAM.
- If the GPU is underused while battles are slow, adjust `--jobs`; battle
  simulation and much of search are CPU work. More workers can also increase
  CPU contention, so compare a few values rather than setting it to every core.
- Raise `--nodes` to collect stronger search targets, knowing that each battle
  takes longer. Raise `--games` for broader self-play experience; more epochs
  cannot replace missing matchup variety.
- Keep some archive and heuristic opponents in `--mix` and keep exploration
  above zero early on. Eliminating diversity can make self-play reinforce its
  own mistakes.
- Do not judge a model by training loss or a tiny league result alone. Use
  several rounds and enough gate blocks to make the confidence interval useful.
- For a wiring smoke test only, try:

  ```powershell
  node scripts\train-hybrid.js --rounds 1 --games 2 --gate-blocks 1 --nodes 1 --epochs 2 --min-positions 1 --no-write
  ```

  It intentionally cannot pass the default 10-block promotion minimum and is
  not a strength evaluation.

### Promote a model

After reviewing a run, start or resume it without `--no-write`. The shipped
`js/sim/ai/hybrid/weights.json` is replaced only when the candidate meets both
promotion thresholds. Candidates and league evidence remain in the run folder
whether or not they are promoted.

### Retest a saved candidate without retraining

The trainer can run a larger paired league test for a saved candidate without
editing `state.json`, fitting another model, or touching the shipped weights:

```powershell
node scripts\train-hybrid.js --retest-candidate training\r10\candidate.json --gate-blocks 240 --jobs 6 --nodes 60 --seed retest-r10 --no-write
```

This compares the candidate to the saved current best in `training\state.json`
using the chosen block count, search budget, and a new seed. Results and
resumable block state go under `training\retests\`. If interrupted, rerun the
same command to resume. This is an evaluation only: even a candidate that
passes the printed thresholds is not automatically promoted.

### Start a separate experiment

Use a new checkpoint path to keep experiments isolated:

```powershell
node scripts\train-hybrid.js --dir training\experiment-2 --seed experiment-2
```

`--fresh` deletes the selected `--dir` and starts that experiment over. Check
the path carefully before using it; it removes checkpoints and replay data
inside that directory.

## What happens in a round

1. **Battle data:** games are scheduled across all currently legal teams.
   Opponents are drawn from current self-play, archived generations, and the
   heuristic bot according to `--mix`. The learner also uses annealed
   heuristic exploration, controlled by `--explore` and `--explore-final`.
2. **Model fitting:** recent rounds are replayed together. The value net learns
   normalized battle outcomes; the policy net distills stronger search targets
   and includes a policy-gradient term. CUDA logs show training/validation
   positions, loss, best epoch, MAE, and win/loss prediction.
3. **League test:** the candidate plays the current best on a reserved subset
   of team matchups with equal search budgets. One block contains four paired
   games. Elo and SPRT evidence are reported even when there is not enough
   evidence to promote.

The terminal shows the current phase, progress, rate and ETA, matchup or league
record, decision count, and integrity totals. A healthy run should have zero
game errors, illegal choices, and fallbacks. The gate can still reject a
candidate with a healthy run if its held-out performance is not convincing.

## Options and defaults

Run `node scripts/train-hybrid.js --help` for the same list directly in the
terminal.

| Option | Default | What it controls |
| --- | --- | --- |
| `--rounds N` | `3` | Total rounds to finish in this run. |
| `--games N` | `400` | Self-play games collected per round, balanced across legal teams. |
| `--gate-blocks N` | `60` | Held-out match blocks per round; each block contains four paired games. |
| `--jobs N` | Up to `4` with CUDA; max(`1`, CPU cores minus one) with `--cpu` | Parallel battle workers. More workers can increase CPU and memory use. |
| `--nodes N` | `60` | Search nodes per move during collection and league testing. Raise for stronger/slower targets; keep the same value across comparisons. |
| `--hidden N` | `128` (`16` with `--cpu`) | Width of each hidden layer in the value and policy networks. Larger networks need more data and fitting time. |
| `--epochs N` | `60` (`80` with `--cpu`) | Maximum value-network fitting epochs. Policy fitting uses at least 20 epochs or one quarter of this value. |
| `--batch-size N` | `4096` | CUDA mini-batch size. Larger batches can improve throughput but use more VRAM. |
| `--patience N` | `10` | Early-stop after this many epochs without validation improvement. `0` disables early stopping. |
| `--replay N` | `3` | Number of recent rounds included in fitting. Older rows with an incompatible feature count are skipped. |
| `--mix A,B,C` | `0.75,0.15,0.10` | Relative shares of current self-play, archived models, and heuristic opponents. Values are normalized; keep all non-negative and their sum above zero. If no archived model exists, its share becomes self-play. |
| `--explore N` | `0.10` | Fraction of learner decisions delegated to the heuristic at the start of training. |
| `--explore-final N` | `0.02` | Exploration fraction at the final round. The rate is annealed across rounds. |
| `--min-positions N` | `300` | Minimum compatible battle decisions required before fitting. Increase `--games` if this check stops the run. |
| `--min-score N` | `0.52` | Minimum held-out score required for promotion; `0.52` means 52%. |
| `--min-lo N` | `0.50` | Minimum lower bound of the 95% confidence interval for promotion; `0.50` means above 50%. |
| `--min-blocks N` | `10` | Minimum completed league blocks required before promotion. |
| `--seed TEXT` | `train1` | Seed prefix for deterministic schedules and game randomness. Use different seeds for independent experiments. |
| `--time-limit SECONDS` | Unlimited | Stop after approximately this many seconds and retain resumable progress. |
| `--dir PATH` | `training` | Directory for checkpoints, replay, candidate, archive, and results. |
| `--tera` | Off | Allow teams that need Terastallization to be considered legal. |
| `--cpu` | Off | Use CPU fitting (value net only; retain the current policy) and CPU neural inference instead of CUDA. |
| `--no-write` | Off | Keep the shipped weights unchanged, even if a candidate passes the gate. |
| `--fresh` | Off | Remove the selected run directory before starting. |

### Environment variables

| Variable | Purpose |
| --- | --- |
| `PYTHON` | Python executable used for CUDA checks, fitting, and inference. Set it when the desired CUDA-enabled Python is not the first one found on `PATH`. |
| `CUDA_VISIBLE_DEVICES` | Standard PyTorch setting to restrict which CUDA devices are visible. |
| `NO_COLOR` | Disable ANSI colors in terminals that support color. Piped output is plain text automatically. |

## Reading the results

- **Value validation loss / MAE:** lower is better for held-out training rows,
  but these values alone do not prove stronger play.
- **Validation split:** the fitter shuffles the collected rows and holds out
  about 10% for validation. It is not a separate set of teams or battles, so
  use the league gate—not the fitting split—to judge play strength.
- **Win/loss prediction:** how often the held-out value prediction correctly
  predicts the sign of a resolved outcome. Ties are excluded.
- **Policy top-action agreement:** how often the learned policy's top action
  matches the search target's top action on held-out rows.
- **League score and confidence interval:** the candidate's paired held-out
  performance against the best network. Promotion requires a clear edge, not
  just a lower training loss.
- **Elo / SPRT:** additional progress evidence. SPRT can stay inconclusive when
  the gate is small; it does not override the promotion rule.
- **Errors / illegal / fallbacks:** integrity counters. The trainer refuses to
  fit after collection integrity failures and refuses to promote after gate
  failures.

The model is learning from the experience and team pool available in each run;
no finite training run guarantees perfect play on every team or matchup.
