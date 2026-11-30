---
name: repo-xray
description: "Generates a sub-second, read-only Markdown, JSON, and deterministic SVG architecture and risk map of any repository (entry scripts, CI workflows, largest code hotspots, skill SHA-256 invariant coverage, and redacted secret scan with POSIX paths)."
argument-hint: "[directory] [--json] [--out map.md] [--svg architecture.svg]"
---

# Repo-Xray

Never edit a codebase blind: **inspect real entry points, CI gates, module hotspots, and secret hygiene in under a second before planning changes.**

```bash
node "${CLAUDE_SKILL_DIR}/scripts/xray.mjs" . --svg docs/architecture.svg
```

<!-- INVARIANT START -->
## Invariants

1. Strictly read-only (aside from optional explicit `--out` or `--svg` output paths) — never mutates source files.
2. Reports only empirically counted files, `package.json` scripts, CI workflows, and skills with normalized `/` POSIX paths across all operating systems.
3. Never prints plaintext secret or token values — reports only file path, line number, and pattern class.
<!-- INVARIANT END -->

## Workflow

1. **Generate the architecture & risk map:**
   ```bash
   node "${CLAUDE_SKILL_DIR}/scripts/xray.mjs" .
   node "${CLAUDE_SKILL_DIR}/scripts/xray.mjs" . --json
   node "${CLAUDE_SKILL_DIR}/scripts/xray.mjs" . --out map.md --svg architecture.svg
   ```
2. **Inspect top 5 LOC hotspots, existing test runners, and SHA-256 skill invariant coverage** before opening large files.
