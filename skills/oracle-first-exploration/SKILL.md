---
name: oracle-first-exploration
description: "Replaces slow manual UI/API trial-and-error with a fast headless state-space oracle searched via parallel BFS or A* (up to 710k nodes/sec, >16.7M sharded states, SHA-256 checkpoints). Automatically surfaces shortest goal paths, traps, decoys, and dead actions, then verifies the winning path once in the real system."
argument-hint: "<adapter.mjs> [--mode bfs|astar] [--depth 12] [--nodes 5000]"
---

# Oracle-First Exploration

**Core rule:** Never brute-force a slow UI, API, config labyrinth, or state machine by hand. Extract its transition logic into a read-only headless adapter, search systematically via BFS or A*, and verify the discovered path **once** in the live target.

```bash
node "${CLAUDE_SKILL_DIR}/scripts/explore.mjs" "${CLAUDE_SKILL_DIR}/examples/toy-adapter.mjs" --depth 12 --nodes 5000
```

<!-- INVARIANT START -->
## Invariants

1. The oracle adapter is strictly read-only with respect to production state during search; real mutations happen only after calibration and path verification.
2. `goal: true` is only emitted on a hard, verifiable signal (status code, cryptographic check, terminal state), never on plausible-sounding prose.
3. Calibration against 2-3 known transitions precedes full-space exploration; any mismatch halts search until the adapter matches ground truth.
<!-- INVARIANT END -->

## Workflow

1. **Extract transition rules** (`initial`, `actions(state)`, `step(state, action)`, optional `key(state)` and `heuristic(state)`).
   - Reference templates: `${CLAUDE_SKILL_DIR}/examples/toy-adapter.mjs`, `${CLAUDE_SKILL_DIR}/examples/game-adapter.mjs`, `${CLAUDE_SKILL_DIR}/examples/labyrinth.mjs`, and `${CLAUDE_SKILL_DIR}/examples/grid-adapter.mjs`.
2. **Run parallel BFS or A* exploration:**
   ```bash
   node "${CLAUDE_SKILL_DIR}/scripts/explore.mjs" my-adapter.mjs --mode bfs --depth 15 --nodes 10000
   node "${CLAUDE_SKILL_DIR}/scripts/explore.mjs" "${CLAUDE_SKILL_DIR}/examples/game-adapter.mjs" --mode astar --depth 30
   ```
   - Returns shortest/cheapest `ZIEL` path, deduplicated `FALLE` traps with hit counts, dead actions (`nie wirksam`), and throughput metrics.
   - Supports crash-safe SHA-256 checkpoints (`--checkpoint run.ck`) with automatic `.bak` fallback and heap-overflow protection.
3. **Counter-probe once** in the real system to confirm the hard success signal.
