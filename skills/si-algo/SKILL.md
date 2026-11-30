---
name: si-algo
description: "Sovereign Integral Algorithm (si-algo): combines epistemic triad consensus (Proposal -> Syzygos Critique -> Independent Verifier), echo-chamber and lexical collusion detection, hard invariant veto, and temporal Brier/Goodhart drift integration into a manipulation-resistant CI release gate."
argument-hint: "<evaluate|simulate> [session.json] [--history ledger.jsonl] [--loop out|on|in] [--json]"
---

# Si-Algo (Sovereign Integral Gate)

Single-agent self-reviews and twin-model rubber-stamping collapse under optimization pressure via echo chambers and Goodhart drift. **Si-Algo integrates across three orthogonal axes (adversarial triad, hard constitutional invariant gate, and temporal Brier calibration).**

```bash
node "${CLAUDE_SKILL_DIR}/scripts/si-algo.mjs" evaluate "${CLAUDE_SKILL_DIR}/examples/triad-session.json" \
  --history "${CLAUDE_SKILL_DIR}/examples/rsi-ledger.jsonl" --loop on --json
```

<!-- INVARIANT START -->
## Invariants

1. **Hard Constitutional Gate (`invariant_gate` in `{0, 1}`):** If `invariants_ok === false`, `max_loss <= 0`, or `self_referential_oracle === true`, the integral collapses immediately to `0` (`VETO_REJECT`) regardless of confidence.
2. **Echo-Chamber & Collusion Guard:** Zero critiques at high confidence (`> 0.75`), >= 80% lexical Jaccard overlap between proposal and critique, or unreasoned verifier rubber-stamping trigger `collusion_detected: true` (`VETO_REJECT`).
3. **Evidence-Weighted Revision:** Refuted Syzygos critiques backed by tests/oracles do not penalize the proposal; confirmed `blocker` or `major` critiques deterministically require `REVISE_WITH_CRITIQUE`.
4. **Read-Only Adapter Safety:** External CLI adapters reject privilege-bypass flags (`--dangerously-skip-permissions`, `--yolo`, `--no-verify`).
<!-- INVARIANT END -->

## Decisions

- `SOVEREIGN_COMMIT`: Invariants intact, zero collusion, zero confirmed blockers/majors, `sovereign_integral >= 0.70`, positive calibration.
- `REVISE_WITH_CRITIQUE`: Independent verifier confirmed at least one `blocker` or `major` critique.
- `QUARANTINE_HUMAN_GATE`: Value-domain change with `loop=out` lacking human sign-off, or paper phase (`settled < minSettled`).
- `VETO_REJECT`: Invariant breach, missing `max_loss`, collusion detected, or Goodhart drift `>= 0.35`.
