#!/usr/bin/env node
// Skill Linter — validates SKILL.md frontmatter, <= 200 line budget, INVARIANT blocks,
// file references, and zero secret / local user path leaks across skills/<name>.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_LINES = 200;
const MAX_DESC = 1024;
const BLOCKED = [
  [/\bsk-ant-[a-z0-9_-]{10,}/i, "Anthropic API key/token"],
  [/\bgh[pousr]_[A-Za-z0-9_]{20,}/, "GitHub token"],
  [/[A-Za-z]:\\Users\\[A-Za-z0-9_.-]+/, "local Windows user path"],
  [/\/Users\/[A-Za-z0-9_.-]+\//, "local macOS user path"],
];

export function lintSkillDir(dir) {
  const d = path.resolve(dir);
  const name = path.basename(d);
  const skillFile = path.join(d, "SKILL.md");
  const errors = [];
  if (!fs.existsSync(skillFile)) return [`${name}: SKILL.md missing`];
  const raw = fs.readFileSync(skillFile, "utf8");
  const lines = raw.split(/\r?\n/).length;
  if (lines > MAX_LINES) errors.push(`${name}: SKILL.md has ${lines} lines (budget ${MAX_LINES})`);

  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (!fm) errors.push(`${name}: YAML frontmatter missing`);
  else {
    const field = (k) =>
      new RegExp(`^${k}:\\s*(.+)$`, "m")
        .exec(fm[1])?.[1]
        ?.trim()
        .replace(/^["']|["']$/g, "");
    const rawDesc = /^description:\s*(.+)$/m.exec(fm[1])?.[1]?.trim() ?? "";
    if (/:\s/.test(rawDesc) && !/^["'].*["']$/.test(rawDesc)) {
      errors.push(`${name}: description contains unquoted ': ' (invalid YAML)`);
    }
    const fmName = field("name");
    const desc = field("description") ?? "";
    if (fmName !== name) errors.push(`${name}: frontmatter name '${fmName ?? ""}' != folder '${name}'`);
    if (!desc) errors.push(`${name}: frontmatter description missing`);
    if (desc.length > MAX_DESC) errors.push(`${name}: description ${desc.length} chars > ${MAX_DESC}`);
  }

  if (!/<!-- INVARIANT START -->[\s\S]+<!-- INVARIANT END -->/.test(raw)) {
    errors.push(`${name}: invariant block (<!-- INVARIANT START/END -->) missing`);
  }

  for (const m of raw.matchAll(/\$\{CLAUDE_SKILL_DIR\}\/([\w./-]+)/g)) {
    if (!fs.existsSync(path.join(d, m[1]))) errors.push(`${name}: missing referenced file ${m[1]}`);
  }

  const walk = (p) => {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      if (e.name === ".git" || e.name === "node_modules") continue;
      const full = path.join(p, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(md|mjs|js|json|ya?ml|sh)$/i.test(e.name)) {
        const txt = fs.readFileSync(full, "utf8");
        for (const [re, label] of BLOCKED) {
          if (re.test(txt)) {
            errors.push(`${name}/${path.relative(d, full).replace(/\\/g, "/")}: hygiene violation (${label})`);
          }
        }
      }
    }
  };
  walk(d);
  return errors;
}

export function lintSkillsRoot(rootOrDirs) {
  const dirs = [];
  for (const item of Array.isArray(rootOrDirs) ? rootOrDirs : [rootOrDirs]) {
    const p = path.resolve(item);
    if (!fs.existsSync(p)) continue;
    if (fs.existsSync(path.join(p, "SKILL.md"))) {
      dirs.push(p);
    } else if (fs.statSync(p).isDirectory()) {
      for (const e of fs.readdirSync(p, { withFileTypes: true })) {
        if (e.isDirectory() && fs.existsSync(path.join(p, e.name, "SKILL.md"))) {
          dirs.push(path.join(p, e.name));
        }
      }
    }
  }
  const errors = dirs.flatMap((d) => lintSkillDir(d));
  return { checked: dirs.length, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const targets = process.argv.slice(2);
  if (!targets.length || targets.includes("--help") || targets.includes("-h")) {
    console.log("Usage: skill-linter.mjs <skills-dir-or-skill-folder> [...]");
    process.exit(targets.length ? 0 : 2);
  }
  const res = lintSkillsRoot(targets);
  for (const e of res.errors) console.error("ERROR  " + e);
  console.log(`checked=${res.checked}  errors=${res.errors.length}`);
  process.exit(res.errors.length ? 1 : 0);
}
