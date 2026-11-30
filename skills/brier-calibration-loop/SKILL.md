---
name: brier-calibration-loop
description: "Evaluates and calibrates forecasting, routing, or strategy agents on settled JSONL outcomes (Paper-before-Real gate). Computes Brier score, brier_delta against baseline probabilities, traps unbounded-loss or coin-flip categories, and emits REAL_ELIGIBLE, PAPER_ONLY, or REVERT_OR_DROP verdicts."
argument-hint: "<predictions.jsonl> [--min-settled 10] [--json]"
---

# Brier-Calibration-Loop

The honest metric for decision and forecasting agents is **`brier_delta` against a reference baseline**, never lucky short-term variance. Paper loops run continuously; production promotion follows settled calibration evidence.

```bash
node "${CLAUDE_SKILL_DIR}/scripts/calibrate.mjs" predictions.jsonl --min-settled 10 --json
```

<!-- INVARIANT START -->
## Invariants

1. No category is promoted to `real_eligible: true` while settled cases are below `--min-settled` or `brier_delta <= 0` (`brier_delta = ref_brier - agent_brier`).
2. Pure 50/50 coin-flip categories (`coin-flip`, `lottery`, `martingale`, `unbounded`) or records with `max_loss <= 0` are quarantined as `FALLE` traps.
3. Any strategy edit whose settled `brier_delta` drops to `<= 0` receives a mandatory `REVERT_OR_DROP` verdict.
<!-- INVARIANT END -->

## Workflow

1. **Log settled predictions as JSONL** (`{"category":"ci-risk","prob":0.82,"ref_prob":0.55,"outcome":1,"max_loss":10}`):
   ```bash
   node "${CLAUDE_SKILL_DIR}/scripts/calibrate.mjs" predictions.jsonl --min-settled 10 --json
   ```
2. **Enforce category verdicts:**
   - `REAL_ELIGIBLE`: `settled >= minSettled` and `brier_delta > 0`.
   - `PAPER_ONLY`: `brier_delta > 0`, accumulating sample size (`settled < minSettled`).
   - `REVERT_OR_DROP`: `brier_delta <= 0` (underperforming baseline).
