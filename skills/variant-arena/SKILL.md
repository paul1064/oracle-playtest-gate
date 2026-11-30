---
name: variant-arena
description: "Benchmarks two or more candidate implementations deterministically in interleaved rounds. Enforces a hard correctness gate (exit code 0 + optional stdout regex) before ranking passing candidates by measured median latency."
argument-hint: "--candidate a=\"cmd1\" --candidate b=\"cmd2\" [--rounds 5] [--stdout REGEX]"
---

# Variant-Arena

Never guess which implementation is faster or cleaner: **gate every candidate on a hard correctness signal first, then rank passing candidates via interleaved warmup and median timing.**

```bash
node "${CLAUDE_SKILL_DIR}/scripts/arena.mjs" --candidate bfs="node a.mjs" --candidate astar="node b.mjs" --stdout "ZIEL" --rounds 3
```

<!-- INVARIANT START -->
## Invariants

1. Any candidate that fails the correctness signal (non-zero exit code or missing `--stdout` regex match) is immediately disqualified regardless of speed.
2. All candidates receive an identical warmup pass followed by interleaved measurement rounds to eliminate thermal and OS cache bias.
3. If zero candidates pass the correctness gate, `arena.mjs` exits with code `1`.
<!-- INVARIANT END -->

## Workflow

1. **Define the hard correctness signal** (exit code `0` + deterministic `--stdout` pattern).
2. **Run interleaved rounds:**
   ```bash
   node "${CLAUDE_SKILL_DIR}/scripts/arena.mjs" \
     --candidate fast="node fast.mjs" \
     --candidate baseline="node baseline.mjs" \
     --stdout "PASS_TOKEN" --rounds 5 --json
   ```
3. **Keep the median-time winner** and record rejected variants with their measured timings in the commit or patch report so dead ends are never re-explored.
