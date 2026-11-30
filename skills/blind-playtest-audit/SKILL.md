---
name: blind-playtest-audit
description: "Audits interactive web apps, landing pages, puzzle UIs, and terminal interfaces in Fresh-Eyes mode without insider assumptions. Detects dead placeholder links, unvalidated form sentinels, QWERTZ dead-key traps, terminal focus loss, double-click text selection leaks, and anti-slop layout defects."
argument-hint: "<file.html|directory> [--json]"
---

# Blind-Playtest-Audit

First-time visitors only see what the interface feeds back to them. **Blind-Playtest-Audit** tests web apps, interactive tools, and landing pages in strict *Fresh-Eyes* mode before launch.

```bash
node "${CLAUDE_SKILL_DIR}/scripts/playtest-lint.mjs" <index.html|directory> [--json]
```

<!-- INVARIANT START -->
## Invariants

1. Every finding reports an explicit severity (`HOCH` / `MITTEL` / `NIEDRIG`), exact file and line, observed behavior, and a minimal actionable fix.
2. Subjective style preferences with no impact on usability, discoverability, accessibility, or user trust are never reported.
3. Interactive audits operate strictly from visible UI affordances first before inspecting source code as a counter-probe.
<!-- INVARIANT END -->

## Workflow

1. **Run the deterministic HTML/JS Fresh-Eyes & Anti-Slop linter:**
   ```bash
   node "${CLAUDE_SKILL_DIR}/scripts/playtest-lint.mjs" ./public --json
   ```
   Detects high-frequency Fresh-Eyes failure classes:
   - **Dead / placeholder links (`dead-link`):** `href="#"`, empty `href=""`, or `javascript:void(0)`.
   - **Unvalidated form sentinels (`unvalidated-placeholder`):** `BITTE-WÄHLEN` or `SELECT-OPTION` values lacking submit/copy validation.
   - **QWERTZ keyboard traps (`qwertz-backquote-trap`):** Sole backtick (`` ` ``) shortcuts without `Ctrl+K` / `Cmd+K` or button fallback.
   - **Accidental text selection (`dblclick-selection`):** `dblclick` handlers missing `user-select: none`.
   - **Terminal focus loss (`terminal-focus-loss`):** Terminal containers without a `window.getSelection()`-guarded click-to-focus handler.
   - **Anti-slop UI checks (`unlabeled-icon-button`, `unbalanced-grid-orphan`):** Icon-only buttons missing `aria-label`/`title` and unbalanced 3-column orphan grids.
2. **Pair with headless browser verification (`playwright-mcp` / `hallmark`):**
   - Verify rapid `Enter` submission, mobile viewport overflow, and sub-mode command routing.
3. **Prioritize fixes (`HOCH` -> `MITTEL` -> `NIEDRIG`) and re-run until exit code `0`.**
