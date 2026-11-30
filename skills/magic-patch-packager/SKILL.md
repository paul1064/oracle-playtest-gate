---
name: magic-patch-packager
description: "Packages autonomous or read-only agent runs into a clean, verifiable MagicNNN/ delivery bundle (REPORT.md, git-apply-verified changes.patch, modified files/, secret-free diff scan, and monotonic ledger.md entry) without touching the user's git index."
argument-hint: "--repo <path> --out <dir> --title \"...\" --before \"...\" --after \"...\""
---

# Magic-Patch-Packager

A clean no-op is always better than an unverified patch. **Magic-Patch-Packager** captures tracked and untracked workspace edits via a temporary `GIT_INDEX_FILE`, scans for leaked secrets, and verifies `git apply --check` against a clean materialization of `HEAD` before writing `MagicNNN/`.

```bash
node "${CLAUDE_SKILL_DIR}/scripts/pack-magic.mjs" --repo . --out ./deliveries \
  --title "Fix playtest dead-link gate" --before "2 high findings" --after "0 findings (18ms)"
```

<!-- INVARIANT START -->
## Invariants

1. Run numbering `MagicNNN` (`001`, `002`, ...) increments monotonically without gaps from `ledger.md`.
2. Any non-empty `changes.patch` must pass `git apply --check` against a clean snapshot of the base commit (`Exit 0`) before the bundle is emitted, without mutating the user's staging index.
3. Neither `REPORT.md`, `changes.patch`, `files/`, nor `ledger.md` may contain plaintext API keys or tokens.
<!-- INVARIANT END -->

## Workflow

1. **Finish workspace edits and run tests to 100% green.**
2. **Package and verify against `HEAD`:**
   ```bash
   node "${CLAUDE_SKILL_DIR}/scripts/pack-magic.mjs" \
     --repo . --out ./deliveries \
     --title "Optimize BFS frontier" --bottleneck "Queue allocation" \
     --before "420 ms" --after "85 ms" --rejected "Variant B (+14% heap)"
   ```
3. **Deliver `MagicNNN/`** containing `REPORT.md`, `changes.patch`, `files/<changed>`, and updated `ledger.md`.
