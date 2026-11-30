#!/usr/bin/env node
// Unified zero-dependency CLI for oracle-playtest-gate (`opg` / `oracle-playtest-gate`).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runPlaytestCli } from "../src/playtest-lint.mjs";
import { runExploreCli } from "../src/oracle-explorer.mjs";
import { SelfImproveVault } from "../src/self-improve-vault.mjs";
import { runArenaCli } from "../src/arena.mjs";
import { runCalibrateCli } from "../src/calibrate.mjs";
import { runSiAlgoCli } from "../src/si-algo.mjs";
import { runPackMagicCli } from "../src/pack-magic.mjs";
import { runXrayCli } from "../src/xray.mjs";
import { lintSkillsRoot } from "../src/skill-linter.mjs";
import { startMcpServer } from "../src/mcp-server.mjs";

const HELP_TEXT = `oracle-playtest-gate (opg) v1.0.0 — Stateful Fresh-Eyes UX QA & Calibrated Agent CI

Install skills:
  npx skills add paul1064/oracle-playtest-gate

Commands:
  opg playtest <file.html|dir> [--json]              Fresh-Eyes UX & anti-slop HTML/JS linter
  opg explore <adapter.mjs> [--mode bfs|astar]       710k-nodes/s BFS/A* state & trap explorer
  opg arena --candidate a="cmd1" --candidate b="cmd2" Interleaved median-time A/B benchmark
  opg calibrate <predictions.jsonl> [--min-settled]  Brier score & Paper-to-Real calibration gate
  opg si-algo <evaluate|simulate> [...]              Proposal x Syzygos x Verifier triad gate
  opg pack-magic --repo . --out <dir> --title "..."  Verified MagicNNN git-apply patch packager
  opg xray [dir] [--json] [--svg map.svg]            Sub-second repo hotspot, secret & SVG mapper
  opg vault-check <SKILL.md>                         SHA-256 constitutional invariant check
  opg lint-skills [skills-dir]                       Validate all SKILL.md files & budgets
  opg mcp                                            Start stdio MCP server + MCP App UI

Options:
  -h, --help     Show this help text
  -v, --version  Print version
`;

export async function runMainCli(argv = process.argv.slice(2)) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(HELP_TEXT);
    return 0;
  }
  if (cmd === "--version" || cmd === "-v") {
    console.log("1.0.0");
    return 0;
  }
  switch (cmd) {
    case "playtest":
      return runPlaytestCli(rest);
    case "explore":
      return await runExploreCli(rest);
    case "arena":
      return runArenaCli(rest);
    case "calibrate":
      return runCalibrateCli(rest);
    case "si-algo":
      return runSiAlgoCli(rest);
    case "pack-magic":
      return runPackMagicCli(rest);
    case "xray":
      return runXrayCli(rest);
    case "vault-check": {
      const f = rest[0];
      if (!f || !fs.existsSync(f)) {
        console.error("Usage: opg vault-check <SKILL.md>");
        return 2;
      }
      const vault = await SelfImproveVault.init(path.basename(path.dirname(path.resolve(f))), fs.readFileSync(f, "utf8"));
      const check = await vault.checkIntegrity();
      console.log(JSON.stringify(check, null, 2));
      return check.ok ? 0 : 1;
    }
    case "lint-skills": {
      const target = rest[0] || "skills";
      const res = lintSkillsRoot(target);
      for (const e of res.errors) console.error("ERROR  " + e);
      console.log(`checked=${res.checked}  errors=${res.errors.length}`);
      return res.errors.length ? 1 : 0;
    }
    case "mcp":
      startMcpServer();
      return null;
    default:
      console.error(`Unknown command: ${cmd}\nRun 'opg --help' for usage.`);
      return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runMainCli().then((code) => {
    if (typeof code === "number") process.exit(code);
  });
}
