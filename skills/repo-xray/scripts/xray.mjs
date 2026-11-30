#!/usr/bin/env node
// Repo-Xray — Sub-second read-only repository architecture, hotspot, skill invariant & redacted secret scanner.
// Normalizes all paths to POSIX `/` across Windows/macOS/Linux and exports deterministic SVG architecture maps.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKIP = new Set([".git", "node_modules", "dist", "build", "target", ".venv", "__pycache__", "coverage"]);
const CODE_EXT = new Set([".mjs", ".js", ".cjs", ".ts", ".tsx", ".jsx", ".py", ".go", ".rs", ".java", ".sh"]);
const SECRET_PATTERNS = [
  [/\bsk-ant-[a-z0-9_-]{10,}/i, "Anthropic-Key"],
  [/\bgh[pousr]_[A-Za-z0-9_]{20,}/, "GitHub-Token"],
  [/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, "Private-Key-PEM"],
];

const toPosix = (p) => String(p).replace(/\\/g, "/");

function escXml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function xrayRepo(rootDir) {
  const root = path.resolve(rootDir);
  const allFiles = [];
  const hotspots = [];
  const findings = [];

  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) allFiles.push(full);
    }
  };
  walk(root);

  for (const f of allFiles) {
    const rel = toPosix(path.relative(root, f));
    const ext = path.extname(f).toLowerCase();
    if (CODE_EXT.has(ext) || ext === ".md" || ext === ".json" || ext === ".yml" || ext === ".yaml") {
      const txt = fs.readFileSync(f, "utf8");
      const lines = txt.split(/\r?\n/);
      if (CODE_EXT.has(ext)) hotspots.push({ file: rel, lines: lines.length });
      if (!rel.endsWith("xray.mjs") && !/(^|[/._-])tests?[/._-]/i.test(rel)) {
        lines.forEach((line, idx) => {
          for (const [re, kind] of SECRET_PATTERNS) {
            if (re.test(line)) findings.push({ file: rel, line: idx + 1, kind });
          }
        });
      }
    }
  }
  hotspots.sort((a, b) => b.lines - a.lines);

  let pkgScripts = {};
  let depsCount = 0;
  const pkgPath = path.join(root, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      pkgScripts = pkg.scripts ?? {};
      depsCount = Object.keys(pkg.dependencies ?? {}).length + Object.keys(pkg.devDependencies ?? {}).length;
    } catch {
      /* ignore invalid json */
    }
  }

  const wfDir = path.join(root, ".github/workflows");
  const workflows = fs.existsSync(wfDir)
    ? fs
        .readdirSync(wfDir)
        .filter((f) => /\.ya?ml$/.test(f))
        .sort()
    : [];

  const skillRoots = [
    path.join(root, "skills"),
    path.join(root, ".claude/skills"),
    path.join(root, ".agents/skills"),
  ];
  const seenSkills = new Map();
  for (const sRoot of skillRoots) {
    if (!fs.existsSync(sRoot)) continue;
    for (const d of fs.readdirSync(sRoot, { withFileTypes: true })) {
      if (!d.isDirectory() || seenSkills.has(d.name)) continue;
      const smPath = path.join(sRoot, d.name, "SKILL.md");
      if (!fs.existsSync(smPath)) continue;
      const smTxt = fs.readFileSync(smPath, "utf8");
      const tracked =
        fs.existsSync(path.join(sRoot, d.name, ".self-improve/invariant.sha256")) ||
        /<!-- INVARIANT START -->[\s\S]+<!-- INVARIANT END -->/.test(smTxt);
      seenSkills.set(d.name, { name: d.name, invariantLocked: tracked });
    }
  }
  const skills = [...seenSkills.values()].sort((a, b) => a.name.localeCompare(b.name));

  return {
    root: path.basename(root),
    total_files: allFiles.length,
    code_files: hotspots.length,
    dependencies: depsCount,
    scripts: pkgScripts,
    workflows,
    skills,
    top_hotspots: hotspots.slice(0, 5),
    secret_findings: findings,
  };
}

export function formatMarkdown(info) {
  const lines = [
    `# Repo-Xray: ${info.root}`,
    ``,
    `- **Dateien gesamt:** ${info.total_files} (Code: ${info.code_files}, externe Abhängigkeiten: ${info.dependencies})`,
    `- **CI-Workflows:** ${info.workflows.length ? info.workflows.join(", ") : "keine"}`,
    `- **Skills:** ${info.skills.length} (${info.skills.filter((s) => s.invariantLocked).length}/${info.skills.length} mit SHA-256-Invariante)`,
    `- **Geheimnis-Funde (geschwärzt):** ${info.secret_findings.length}`,
    ``,
    `## Skript-Einstiegspunkte`,
    ...(Object.keys(info.scripts).length
      ? Object.entries(info.scripts).map(([k, v]) => `- \`npm run ${k}\` → \`${v}\``)
      : ["- keine `package.json`-Skripte"]),
    ``,
    `## Größte Code-Dateien (Top 5)`,
    ...info.top_hotspots.map((h) => `- \`${h.file}\` (${h.lines} Zeilen)`),
  ];
  if (info.secret_findings.length) {
    lines.push(
      "",
      "## Sicherheits-Hinweise (ohne Klartext)",
      ...info.secret_findings.map((f) => `- \`${f.file}:${f.line}\` (${f.kind})`)
    );
  }
  return lines.join("\n") + "\n";
}

/**
 * Deterministic Archify/Graphify-inspired SVG architecture & hotspot card (zero dependencies).
 */
export function renderXraySvg(info) {
  const width = 760;
  const rows = Math.max(info.top_hotspots.length, 1);
  const height = 190 + rows * 34;
  const maxLines = Math.max(1, ...info.top_hotspots.map((h) => h.lines));
  const statusColor = info.secret_findings.length === 0 ? "#10b981" : "#ef4444";

  const bars = info.top_hotspots
    .map((h, i) => {
      const y = 155 + i * 34;
      const barW = Math.max(12, Math.round((h.lines / maxLines) * 320));
      return [
        `<text x="28" y="${y + 15}" fill="#e2e8f0" font-family="ui-monospace, monospace" font-size="12">${escXml(h.file)}</text>`,
        `<rect x="370" y="${y}" width="${barW}" height="20" rx="4" fill="#38bdf8" opacity="0.85"/>`,
        `<text x="${378 + barW}" y="${y + 15}" fill="#94a3b8" font-family="ui-monospace, monospace" font-size="11">${h.lines} LOC</text>`,
      ].join("");
    })
    .join("\n  ");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <rect width="${width}" height="${height}" rx="12" fill="#0b1120" stroke="#1e293b" stroke-width="2"/>
  <text x="28" y="42" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="20" font-weight="700">Repo-Xray // ${escXml(info.root)}</text>
  <circle cx="${width - 140}" cy="36" r="6" fill="${statusColor}"/>
  <text x="${width - 126}" y="40" fill="${statusColor}" font-family="ui-monospace, monospace" font-size="12" font-weight="600">${info.secret_findings.length === 0 ? "HYGIENE PASS" : `${info.secret_findings.length} ALERTS`}</text>
  <text x="28" y="76" fill="#94a3b8" font-family="system-ui, sans-serif" font-size="13">Files: ${info.total_files} | Code: ${info.code_files} | External Deps: ${info.dependencies} | Skills: ${info.skills.length} | CI: ${info.workflows.length}</text>
  <line x1="28" y1="98" x2="${width - 28}" y2="98" stroke="#1e293b" stroke-width="1"/>
  <text x="28" y="130" fill="#cbd5e1" font-family="system-ui, sans-serif" font-size="13" font-weight="600">Top Module Hotspots (LOC Density)</text>
  ${bars}
</svg>\n`;
}

export function runXrayCli(rawArgv = process.argv.slice(2)) {
  const argv = [...rawArgv];
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log("Usage: xray.mjs [dir] [--json] [--out map.md] [--svg architecture.svg]");
    return 0;
  }
  const json = argv.includes("--json") && (argv.splice(argv.indexOf("--json"), 1), true);
  const outIdx = argv.indexOf("--out");
  const outFile = outIdx >= 0 ? argv.splice(outIdx, 2)[1] : null;
  const svgIdx = argv.indexOf("--svg");
  const svgFile = svgIdx >= 0 ? argv.splice(svgIdx, 2)[1] : null;
  const dir = argv[0] || ".";
  if (!fs.existsSync(dir)) {
    console.error(`Pfad existiert nicht: ${dir}`);
    return 2;
  }
  const info = xrayRepo(dir);
  if (svgFile) {
    fs.mkdirSync(path.dirname(path.resolve(svgFile)), { recursive: true });
    fs.writeFileSync(svgFile, renderXraySvg(info));
  }
  const output = json ? JSON.stringify(info, null, 2) + "\n" : formatMarkdown(info);
  if (outFile) {
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    fs.writeFileSync(outFile, output);
  } else {
    process.stdout.write(output);
  }
  return info.secret_findings.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exit(runXrayCli());
}
