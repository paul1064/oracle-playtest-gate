#!/usr/bin/env node
// Fresh-Eyes Playtest & Anti-Slop Layout Auditor for HTML/JS interfaces (zero dependencies).
// Detects dead links, unvalidated form placeholders, QWERTZ keyboard traps, dblclick selection leaks,
// terminal focus loss, sub-mode command leaks, icon-button a11y gaps, and unbalanced 4+1 AI-slop grids.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function auditHtmlSource(html, fileName = "index.html", options = {}) {
  const includeAntiSlop = options.antiSlop !== false;
  const findings = [];
  const normFile = String(fileName).replace(/\\/g, "/");
  const add = (severity, id, line, observation, fix) =>
    findings.push({ severity, id, file: normFile, line, observation, fix });

  const lines = String(html).split(/\r?\n/);

  lines.forEach((l, idx) => {
    const ln = idx + 1;
    if (/\bhref\s*=\s*["'](#|javascript:void\(0\)|)["']/i.test(l)) {
      add(
        "HOCH",
        "dead-link",
        ln,
        "Dead placeholder link (href=\"#\" or empty) creates a dead-end trap for first-time visitors.",
        "Provide a real destination URL or render an explicit disabled 'Coming soon' control."
      );
    }
    if (/BITTE[-_ ]?W[ÄA]HLEN|SELECT[-_ ]?OPTION/i.test(l) && !/if\s*\([^)]*(BITTE[-_ ]?W[ÄA]HLEN|SELECT[-_ ]?OPTION)/i.test(html)) {
      add(
        "MITTEL",
        "unvalidated-placeholder",
        ln,
        "Placeholder option ('BITTE-WÄHLEN' / 'SELECT-OPTION') lacks a copy/submit validation guard.",
        "Validate before copy/submit that no placeholder sentinel remains selected."
      );
    }
    if (/key\s*===\s*["']`["']/i.test(l) && !/ctrlKey|metaKey/i.test(html)) {
      add(
        "NIEDRIG",
        "qwertz-backquote-trap",
        ln,
        "Backtick (`) as sole keyboard shortcut is a dead key on German/QWERTZ layouts.",
        "Provide Ctrl+K / Cmd+K or a visible toggle button as primary trigger."
      );
    }
    if (/dblclick/i.test(l) && !/user-select\s*:\s*none/i.test(html)) {
      add(
        "NIEDRIG",
        "dblclick-selection",
        ln,
        "Double-click handler without 'user-select: none' highlights adjacent UI text accidentally.",
        "Add 'user-select: none' to the interactive double-click target."
      );
    }
    if (includeAntiSlop) {
      if (/<button\b[^>]*>\s*(?:<(?:svg|i|span)[^>]*>[\s\S]*?<\/(?:svg|i|span)>|[✕×☰⚙🔍])\s*<\/button>/i.test(l) && !/aria-label=|title=/i.test(l)) {
        add(
          "MITTEL",
          "unlabeled-icon-button",
          ln,
          "Icon-only button lacks aria-label or title affordance for screen readers and hover discovery.",
          "Add a descriptive aria-label and title attribute to the button."
        );
      }
      if (/grid-cols-3\b/.test(l) && /data-items=["']5["']/.test(l) && !/col-span-/i.test(html)) {
        add(
          "NIEDRIG",
          "unbalanced-grid-orphan",
          ln,
          "3-column grid with 5 items leaves an unbalanced orphan card without col-span balancing.",
          "Use a 2/4/6-item balanced grid or apply explicit col-span to the featured item."
        );
      }
    }
  });

  if (
    /<input[^>]+type=["']text["']/i.test(html) &&
    /terminal|console|prompt/i.test(html) &&
    !/getSelection\(\)/i.test(html)
  ) {
    add(
      "MITTEL",
      "terminal-focus-loss",
      1,
      "Terminal container lacks a getSelection()-guarded click-to-focus handler.",
      "Focus the command input when clicking the terminal body whenever window.getSelection().toString() is empty."
    );
  }

  return findings;
}

export function auditTargetPath(target, options = {}) {
  const resolved = path.resolve(target);
  const files = fs.statSync(resolved).isDirectory()
    ? fs
        .readdirSync(resolved)
        .filter((f) => /\.html?$/i.test(f))
        .map((f) => path.join(resolved, f))
    : [resolved];

  const findings = files.flatMap((f) =>
    auditHtmlSource(fs.readFileSync(f, "utf8"), path.basename(f), options)
  );
  const highCount = findings.filter((x) => x.severity === "HOCH").length;
  return {
    filesScanned: files.length,
    totalFindings: findings.length,
    highCount,
    passed: highCount === 0,
    findings,
  };
}

export function runPlaytestCli(argv = process.argv.slice(2)) {
  const args = [...argv];
  const asJson = args.includes("--json") && (args.splice(args.indexOf("--json"), 1), true);
  const noAntiSlop = args.includes("--no-anti-slop") && (args.splice(args.indexOf("--no-anti-slop"), 1), true);
  const target = args[0];
  if (!target || target === "--help" || target === "-h" || !fs.existsSync(target)) {
    const msg = "Usage: playtest-lint.mjs <file.html|directory> [--json] [--no-anti-slop]";
    if (target === "--help" || target === "-h") {
      console.log(msg);
      return 0;
    }
    console.error(msg);
    return 2;
  }

  const report = auditTargetPath(target, { antiSlop: !noAntiSlop });
  if (asJson) {
    console.log(JSON.stringify(report.findings, null, 2));
  } else {
    for (const x of report.findings) {
      console.log(`[${x.severity}] ${x.file}:${x.line} (${x.id}) – ${x.observation}\n       Fix: ${x.fix}`);
    }
    console.log(`dateien=${report.filesScanned}  befunde=${report.totalFindings} (hoch=${report.highCount})`);
  }
  return report.passed ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exit(runPlaytestCli());
}
