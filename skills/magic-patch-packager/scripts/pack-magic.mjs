#!/usr/bin/env node
// Magic-Patch-Packager — Builds verified MagicNNN/ delivery bundles (REPORT.md, changes.patch, files/, ledger.md).
// Uses pure execFileSync("git", ...) without MSYS sh subprocesses (no `git clone --no-local` shell transport),
// ensuring 100% deterministic Windows + Linux sandbox compatibility.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SECRET_RE = /\b(sk-ant-[a-z0-9_-]{10,}|gh[pousr]_[A-Za-z0-9_]{20,}|whsec_[A-Za-z0-9_]{16,}|rk_live_[A-Za-z0-9_]{16,})\b/i;

export function nextRunNumber(ledgerText = "") {
  const nums = [...String(ledgerText).matchAll(/\bMagic(\d{3})\b/g)].map((m) => +m[1]);
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return String(next).padStart(3, "0");
}

function materializeBaseSnapshot(repo, baseSha, targetDir) {
  execFileSync("git", ["-C", targetDir, "init", "-q"]);
  const trackedRaw = execFileSync("git", ["-C", repo, "ls-tree", "-r", "-z", "--name-only", baseSha], {
    encoding: "utf8",
  });
  const trackedFiles = trackedRaw.split("\0").filter(Boolean);
  for (const rel of trackedFiles) {
    const blob = execFileSync("git", ["-C", repo, "show", `${baseSha}:${rel}`]);
    const dest = path.join(targetDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, blob);
  }
}

export function packMagic({
  repoDir,
  outDir,
  ledgerPath,
  title,
  bottleneck,
  beforeMetric,
  afterMetric,
  rejected = "keine",
  baseRef = "HEAD",
}) {
  const repo = path.resolve(repoDir);
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  const baseSha = git("rev-parse", baseRef).trim();

  const statusOut = git("status", "--porcelain", "-uall").trimEnd();
  const changedFiles = statusOut
    ? statusOut
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) =>
          l
            .slice(3)
            .replace(/^.* -> /, "")
            .replace(/^"|"$/g, "")
            .replace(/\\/g, "/")
        )
    : [];

  const tmpIdx = path.join(os.tmpdir(), `magic-idx-${process.pid}-${Date.now()}`);
  let patch = "";
  try {
    const env = { ...process.env, GIT_INDEX_FILE: tmpIdx };
    execFileSync("git", ["-C", repo, "read-tree", baseSha], { env });
    if (changedFiles.length) execFileSync("git", ["-C", repo, "add", "-A", "--", ...changedFiles], { env });
    patch = execFileSync("git", ["-C", repo, "diff", "--cached", "--binary", baseSha], { encoding: "utf8", env });
  } finally {
    fs.rmSync(tmpIdx, { force: true });
  }

  if (SECRET_RE.test(patch)) {
    throw new Error("Geheimnis/Token im Diff erkannt – Paketierung abgebrochen");
  }

  if (patch.trim()) {
    const verifyDir = fs.mkdtempSync(path.join(os.tmpdir(), "magic-verify-"));
    try {
      materializeBaseSnapshot(repo, baseSha, verifyDir);
      const pFile = path.join(verifyDir, ".check.patch");
      fs.writeFileSync(pFile, patch);
      try {
        execFileSync("git", ["-C", verifyDir, "apply", "--check", pFile], { encoding: "utf8" });
      } catch (err) {
        const stderr = err && typeof err === "object" && "stderr" in err ? String(err.stderr || "").trim() : err.message;
        throw new Error(`git apply --check fehlgeschlagen: ${stderr}`);
      }
    } finally {
      fs.rmSync(verifyDir, { recursive: true, force: true });
    }
  }

  const ledgerFile = ledgerPath ? path.resolve(ledgerPath) : path.join(path.resolve(outDir), "ledger.md");
  const ledgerOld = fs.existsSync(ledgerFile) ? fs.readFileSync(ledgerFile, "utf8") : "# Magic Ledger\n\n";
  const nnn = nextRunNumber(ledgerOld);
  const magicName = `Magic${nnn}`;
  const pkgDir = path.join(path.resolve(outDir), magicName);
  fs.mkdirSync(pkgDir, { recursive: true });

  const today = new Date().toISOString().slice(0, 10);
  const report =
    [
      `# ${magicName} – ${title}`,
      ``,
      `- **Datum:** ${today}`,
      `- **Basis-Commit:** \`${baseSha}\``,
      `- **Engpass:** ${bottleneck}`,
      `- **Messwert vorher:** ${beforeMetric}`,
      `- **Messwert nachher:** ${afterMetric}`,
      `- **Verworfene Kandidaten:** ${rejected}`,
      `- **Geänderte Dateien (${changedFiles.length}):** ${
        changedFiles.length ? changedFiles.map((f) => `\`${f}\``).join(", ") : "keine (Berichtslauf)"
      }`,
      ``,
      `## Einspielen`,
      changedFiles.length ? "```bash\ngit apply changes.patch\n```" : "Keine Code-Änderung in diesem Lauf.",
    ].join("\n") + "\n";

  fs.writeFileSync(path.join(pkgDir, "REPORT.md"), report);
  if (patch.trim()) {
    fs.writeFileSync(path.join(pkgDir, "changes.patch"), patch);
    for (const rel of changedFiles) {
      const src = path.join(repo, rel);
      if (fs.existsSync(src) && fs.statSync(src).isFile()) {
        const dst = path.join(pkgDir, "files", rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
      }
    }
  }

  fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
  const entry = `- **${magicName}** (${today}) | ${title} | Dateien: ${changedFiles.length} | ${beforeMetric} → ${afterMetric} | Verworfen: ${rejected}\n`;
  fs.writeFileSync(ledgerFile, ledgerOld + entry);
  return { magicName, pkgDir, baseSha, changedFiles: changedFiles.length };
}

export function runPackMagicCli(rawArgv = process.argv.slice(2)) {
  const argv = [...rawArgv];
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(
      'Usage: pack-magic.mjs --repo <dir> --out <dir> --title "..." --before "..." --after "..." [--bottleneck "..."] [--rejected "..."]'
    );
    return 0;
  }
  const take = (k, d = null) => {
    const i = argv.indexOf("--" + k);
    return i < 0 ? d : argv.splice(i, 2)[1];
  };
  const repoDir = take("repo", ".");
  const outDir = take("out");
  const ledgerPath = take("ledger");
  const title = take("title");
  const bottleneck = take("bottleneck", title);
  const beforeMetric = take("before");
  const afterMetric = take("after");
  const rejected = take("rejected", "keine");
  if (!outDir || !title || !beforeMetric || !afterMetric) {
    console.error(
      'Nutzung: pack-magic.mjs --repo <dir> --out <dir> --title "..." --before "..." --after "..." [--bottleneck "..."] [--rejected "..."]'
    );
    return 2;
  }
  try {
    const r = packMagic({ repoDir, outDir, ledgerPath, title, bottleneck, beforeMetric, afterMetric, rejected });
    console.log(`${r.magicName} geschnürt in ${r.pkgDir} (Basis ${r.baseSha.slice(0, 7)}, Dateien=${r.changedFiles})`);
    return 0;
  } catch (e) {
    console.error("FEHLER: " + e.message);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exit(runPackMagicCli());
}
