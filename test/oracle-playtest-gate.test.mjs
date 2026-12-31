import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  SelfImproveVault,
  auditHtmlSource,
  computeSovereignIntegral,
  evaluatePredictions,
  explore,
  exploreOracle,
  formatMarkdown,
  lintSkillsRoot,
  orchestrateTriad,
  packMagic,
  renderXraySvg,
  runArena,
  runReadOnlyAgentCmd,
  simulateIntegralTrajectory,
  xrayRepo,
} from "../src/index.mjs";
import { APP_RESOURCE_URI, TOOLS, handleRpcRequest } from "../src/mcp-server.mjs";
import edgeWorker from "../worker/src/index.mjs";
import { AUDIT_PRICE_MICRO_USDC, signHmacHex } from "../worker/src/billing-gate.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const BIN_CLI = path.join(REPO_ROOT, "bin", "oracle-playtest-gate.mjs");
const EXPLORE_CLI = path.join(REPO_ROOT, "skills", "oracle-first-exploration", "scripts", "explore.mjs");
const EXPLORE_EX = (f) => path.join(REPO_ROOT, "skills", "oracle-first-exploration", "examples", f);
const SI_SESSION = path.join(REPO_ROOT, "skills", "si-algo", "examples", "triad-session.json");
const SI_LEDGER = path.join(REPO_ROOT, "skills", "si-algo", "examples", "rsi-ledger.jsonl");

test("1. CLI --help, --version, and all 7 bundled skills pass skill-linter with 0 errors", () => {
  const helpRun = spawnSync(process.execPath, [BIN_CLI, "--help"], { encoding: "utf8" });
  assert.equal(helpRun.status, 0);
  assert.match(helpRun.stdout, /npx skills add paul1064\/oracle-playtest-gate/);

  const lintRes = lintSkillsRoot(path.join(REPO_ROOT, "skills"));
  assert.equal(lintRes.checked, 7);
  assert.deepEqual(lintRes.errors, []);
});

test("2. blind-playtest-audit detects Fresh-Eyes UX traps + anti-slop layout defects and passes clean HTML", () => {
  const badHtml = `
    <div class="terminal"><input type="text" id="cmd"></div>
    <a href="#">Submit</a>
    <select><option>BITTE-WÄHLEN</option></select>
    <button><svg><path d="M0 0"/></svg></button>
    <div class="grid grid-cols-3" data-items="5"></div>
    <script>
      window.addEventListener("keydown", (e) => { if (e.key === "\`") openTerm(); });
      cursor.addEventListener("dblclick", triggerSecret);
    </script>
  `;
  const findings = auditHtmlSource(badHtml, "portal-demo.html");
  const ids = findings.map((r) => r.id);
  assert.ok(ids.includes("dead-link"));
  assert.ok(ids.includes("unvalidated-placeholder"));
  assert.ok(ids.includes("qwertz-backquote-trap"));
  assert.ok(ids.includes("dblclick-selection"));
  assert.ok(ids.includes("terminal-focus-loss"));
  assert.ok(ids.includes("unlabeled-icon-button"));
  assert.ok(ids.includes("unbalanced-grid-orphan"));

  const cleanHtml = `
    <style>.cursor { user-select: none; }</style>
    <div class="terminal" onclick="if(!window.getSelection().toString()) cmd.focus()">
      <input type="text" id="cmd">
    </div>
    <button aria-label="Close" title="Close">×</button>
    <a href="https://github.com/paul1064/oracle-playtest-gate">GitHub</a>
    <script>
      if (val === "BITTE-WÄHLEN") alert("Please choose an option");
      window.addEventListener("keydown", (e) => { if (e.ctrlKey && e.key === "k") openTerm(); });
    </script>
  `;
  assert.deepEqual(auditHtmlSource(cleanHtml, "clean.html"), []);
});

test("3. OracleExplorer (BFS/A*, traps, decoys, checkpoints & inlined grid-adapter fixture)", async () => {
  const toy = await import(pathToFileURL(EXPLORE_EX("toy-adapter.mjs")).href);
  const graphRes = await exploreOracle(toy, { maxDepth: 8, maxNodes: 500 });
  assert.equal(graphRes.found, true);
  assert.deepEqual(graphRes.goals[0].path, ["left", "left", "right", "left", "open"]);
  assert.equal(graphRes.traps.length, 1);
  assert.equal(graphRes.decoys.length, 1);
  assert.deepEqual(graphRes.deadActions, ["wait"]);
  assert.ok(graphRes.nodes.some((n) => n.kind === "goal"));

  const game = await import(pathToFileURL(EXPLORE_EX("game-adapter.mjs")).href);
  const astarRes = await explore(game, { mode: "astar", depth: 30 });
  assert.equal(astarRes.goals[0].cost, 15);

  // Checkpoint resume & inlined grid-adapter.mjs verification
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "opg-explore-"));
  try {
    const ck = path.join(tmp, "grid.ck");
    const gridPath = EXPLORE_EX("grid-adapter.mjs");
    const part1 = spawnSync(process.execPath, [EXPLORE_CLI, gridPath, "--depth", "4", "--checkpoint", ck], {
      encoding: "utf8",
      env: { ...process.env, W: "8" },
    });
    assert.equal(part1.status, 1);
    const part2 = spawnSync(process.execPath, [EXPLORE_CLI, gridPath, "--depth", "20", "--checkpoint", ck], {
      encoding: "utf8",
      env: { ...process.env, W: "8" },
    });
    assert.equal(part2.status, 0);
    assert.match(part2.stdout, /zustände=63\b/); // 8*8 - 1 = 63
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("4. SelfImproveVault enforces SHA-256 constitutional invariants, friction-gated bumps & trend revert", async () => {
  const md = [
    "---",
    "name: demo-skill",
    "description: Test skill",
    "---",
    "<!-- INVARIANT START -->",
    "1. Never mutate invariant.",
    "<!-- INVARIANT END -->",
    "Body v1",
  ].join("\n");

  const vault = await SelfImproveVault.init("demo-skill", md);
  assert.equal((await vault.checkIntegrity()).ok, true);

  const r1 = vault.logRun("ok", "Initial run", ["Minor clarity note"]);
  vault.snapshot();
  await assert.rejects(
    () => vault.bump(r1.id, md.replace("Never mutate invariant.", "Mutated!"), "Bad edit"),
    /Invariant block changed/
  );

  const nextVer = await vault.bump(r1.id, md.replace("Body v1", "Body v2"), "Clarified body");
  assert.equal(nextVer, "0.1.1");

  vault.logRun("fail", "Run A on 0.1.1");
  vault.logRun("fail", "Run B on 0.1.1");
  const trend = vault.evaluateTrend();
  assert.equal(trend.regression, true);

  const revertedVer = await vault.revert();
  assert.equal(revertedVer, "0.1.2");
  assert.match(vault.exportState().content, /Body v1/);
});

test("5. variant-arena disqualifies fast broken candidates and picks fastest valid candidate", () => {
  const res = runArena({
    rounds: 3,
    stdoutRegex: "OK_SIGNAL",
    candidates: [
      { name: "broken-instant", cmd: process.execPath, args: ["-e", "process.exit(1)"] },
      { name: "decoy-no-signal", cmd: process.execPath, args: ["-e", "console.log('wrong')"] },
      // Delay must dominate Windows process-spawn jitter; 80ms was smaller than runner variance.
      { name: "slow-valid", cmd: process.execPath, args: ["-e", "setTimeout(()=>console.log('OK_SIGNAL'), 400)"] },
      { name: "fast-valid", cmd: process.execPath, args: ["-e", "console.log('OK_SIGNAL')"] },
    ],
  });
  const detail = JSON.stringify(res);
  assert.equal(res.results.find((r) => r.name === "broken-instant").passed, false, detail);
  assert.equal(res.results.find((r) => r.name === "decoy-no-signal").passed, false, detail);
  assert.equal(res.results.find((r) => r.name === "slow-valid").passed, true, detail);
  assert.equal(res.results.find((r) => r.name === "fast-valid").passed, true, detail);
  assert.equal(res.winner, "fast-valid", detail);
});

test("6. brier-calibration-loop & si-algo enforce calibration, collusion guard, and read-only adapter safety", async () => {
  const recs = [
    ...Array.from({ length: 5 }, () => ({ category: "qa-gate", prob: 0.85, ref_prob: 0.55, outcome: 1, max_loss: 10 })),
    ...Array.from({ length: 5 }, () => ({ category: "overconfident", prob: 0.9, ref_prob: 0.5, outcome: 0, max_loss: 10 })),
    { category: "coin-flip", prob: 0.6, ref_prob: 0.5, outcome: 1, max_loss: 10 },
  ];
  const cal = evaluatePredictions(recs, { minSettled: 5 });
  assert.equal(cal.categories["qa-gate"].verdict, "REAL_ELIGIBLE");
  assert.equal(cal.categories.overconfident.verdict, "REVERT_OR_DROP");
  assert.equal(cal.traps.length, 1);

  const ev = spawnSync(process.execPath, [BIN_CLI, "si-algo", "evaluate", SI_SESSION, "--history", SI_LEDGER, "--json"], {
    encoding: "utf8",
  });
  assert.equal(ev.status, 0, ev.stderr);
  assert.equal(JSON.parse(ev.stdout).decision, "SOVEREIGN_COMMIT");

  const unanchored = simulateIntegralTrajectory({ cycles: 20, mode: "unanchored" });
  assert.equal(unanchored.final.decision, "VETO_REJECT");

  assert.throws(() => runReadOnlyAgentCmd(["claude", "--dangerously-skip-permissions"], "hi"), /Sicherheits-Sperre/);
  const echoOut = runReadOnlyAgentCmd([process.execPath, "-e", "console.log('READONLY_OK')"], "");
  assert.equal(echoOut, "READONLY_OK");

  const triadRes = await orchestrateTriad({
    task: "Verify edge worker rate limit",
    adapters: {
      proposer: async () => ({ summary: "Sliding window limiter", confidence: 0.84, max_loss: 10, invariants_ok: true, domain: "objective" }),
      syzygos: async () => [{ id: "c1", severity: "minor", claim: "Check memory cap", evidence: "2048 keys" }],
      verifier: async () => ({
        verification: [{ critique_id: "c1", confirmed: false, reason: "Evicts oldest bucket at 2048", oracle_backed: true }],
        verifier_meta: { independent_invariants_ok: true },
      }),
    },
  });
  assert.equal(triadRes.result.decision, "SOVEREIGN_COMMIT");
});

test("7. pack-magic builds Magic001 & Magic002 via pure execFileSync('git') without MSYS sh and blocks secrets", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "opg-magic-"));
  try {
    const repo = path.join(tmp, "repo");
    const out = path.join(tmp, "out");
    fs.mkdirSync(repo);
    execFileSync("git", ["-C", repo, "init", "-q"]);
    execFileSync("git", ["-C", repo, "config", "user.email", "paul1064@users.noreply.github.com"]);
    execFileSync("git", ["-C", repo, "config", "user.name", "paul1064"]);
    fs.writeFileSync(path.join(repo, "app.mjs"), "export const v = 1;\n");
    execFileSync("git", ["-C", repo, "add", "."]);
    execFileSync("git", ["-C", repo, "commit", "-qm", "init"]);

    fs.writeFileSync(path.join(repo, "app.mjs"), "export const v = 2;\n");
    fs.writeFileSync(path.join(repo, "extra.mjs"), "export const ok = true;\n");

    const r1 = packMagic({
      repoDir: repo,
      outDir: out,
      title: "Bump v",
      bottleneck: "Constant",
      beforeMetric: "v=1",
      afterMetric: "v=2",
    });
    assert.equal(r1.magicName, "Magic001");
    assert.ok(fs.existsSync(path.join(r1.pkgDir, "changes.patch")));
    assert.ok(fs.existsSync(path.join(r1.pkgDir, "files", "extra.mjs")));

    const r2 = packMagic({
      repoDir: repo,
      outDir: out,
      title: "Second run",
      bottleneck: "Verify",
      beforeMetric: "10ms",
      afterMetric: "5ms",
    });
    assert.equal(r2.magicName, "Magic002");

    const fakeKey = ["sk-ant-api03", "ABCDEF1234567890"].join("-");
    fs.writeFileSync(path.join(repo, "app.mjs"), `const k = "${fakeKey}";\n`);
    assert.throws(
      () =>
        packMagic({
          repoDir: repo,
          outDir: out,
          title: "Secret leak",
          bottleneck: "Leak",
          beforeMetric: "0",
          afterMetric: "1",
        }),
      /Geheimnis\/Token/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("8. repo-xray normalizes POSIX '/' paths on Windows, redacts secrets, and renders deterministic SVG", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "opg-xray-"));
  try {
    fs.mkdirSync(path.join(tmp, "src"));
    fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
    fs.writeFileSync(path.join(tmp, "src", "app.mjs"), "export const a = 1;\n");
    const fakeSecret = ["sk-ant-api03", "SECRETVALUE123456"].join("-");
    fs.writeFileSync(path.join(tmp, "src", "leak.mjs"), `const k = "${fakeSecret}";\n`);

    const info = xrayRepo(tmp);
    assert.equal(info.secret_findings.length, 1);
    assert.equal(info.secret_findings[0].file, "src/leak.mjs");
    const md = formatMarkdown(info);
    assert.ok(md.includes("src/leak.mjs:1"));
    assert.ok(!md.includes("SECRETVALUE123456"));

    const svg = renderXraySvg(info);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.ok(svg.includes("src/leak.mjs"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("9. MCP Server tools sorting, SEP-1865 MCP App HTML resource, and stdio JSON-RPC batch execution", async () => {
  assert.deepEqual(
    TOOLS.map((t) => t.name),
    [...TOOLS.map((t) => t.name)].sort()
  );

  const resList = await handleRpcRequest({ jsonrpc: "2.0", id: 1, method: "resources/list" });
  assert.equal(resList.result.resources[0].uri, APP_RESOURCE_URI);
  assert.equal(resList.result.resources[0].mimeType, "text/html;profile=mcp-app");

  const resRead = await handleRpcRequest({
    jsonrpc: "2.0",
    id: 2,
    method: "resources/read",
    params: { uri: APP_RESOURCE_URI },
  });
  assert.match(resRead.result.contents[0].text, /Oracle Playtest &amp; Trap Gate/);

  const mcpPath = path.join(REPO_ROOT, "src", "mcp-server.mjs");
  const child = spawn(process.execPath, [mcpPath], { stdio: ["pipe", "pipe", "pipe"] });
  const responses = [];
  let buf = "";
  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? "";
    for (const l of lines) if (l.trim()) responses.push(JSON.parse(l));
  });

  child.stdin.write(
    [
      JSON.stringify({ jsonrpc: "2.0", id: 10, method: "initialize", params: {} }),
      JSON.stringify({ jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "open_playtest_inspector", arguments: {} } }),
    ].join("\n") + "\n"
  );
  child.stdin.end();
  await new Promise((r) => child.on("close", r));

  assert.deepEqual(responses.map((r) => r.id), [10, 11]);
  assert.equal(responses[1].result.structuredContent.exploration.found, true);
});

test("10. Cloudflare Edge Worker enforces HTTP 402 x402/MPP challenge and accepts Human Bearer or x402/MPP receipts", async () => {
  const env = {
    PLAYTEST_SUBSCRIPTION_SECRET: "sub_secret_test_19eur",
    X402_VERIFIER_SECRET: "x402_hmac_secret_test",
    STRIPE_MPP_VERIFIER_SECRET: "mpp_hmac_secret_test",
    X402_NETWORK: "base-mainnet",
  };

  // 1. Health endpoint is public
  const healthRes = await edgeWorker.fetch(new Request("https://edge.example.com/api/health"), env);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.pricing.humanMonthlyEur, 19);
  assert.equal(health.pricing.machineAuditUsd, "0.02");

  // 2. Unauthenticated audit returns HTTP 402 with x402 & Stripe MPP challenge
  const unauthRes = await edgeWorker.fetch(
    new Request("https://edge.example.com/api/v1/audit/playtest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ html: '<a href="#">Dead</a>' }),
    }),
    env
  );
  assert.equal(unauthRes.status, 402);
  assert.match(unauthRes.headers.get("WWW-Authenticate") || "", /x402/);
  const challenge = await unauthRes.json();
  assert.equal(challenge.rails.humanSubscription.priceEurMonthly, 19);
  assert.equal(challenge.rails.x402.priceUsd, "0.02");

  // 3. Valid x402 receipt ($0.02 = 20,000 micro-USDC) succeeds
  const x402Sig = await signHmacHex(env.X402_VERIFIER_SECRET, `nonce1:${AUDIT_PRICE_MICRO_USDC}`);
  const x402Res = await edgeWorker.fetch(
    new Request("https://edge.example.com/api/v1/audit/playtest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Payment": `nonce1:${AUDIT_PRICE_MICRO_USDC}:${x402Sig}`,
      },
      body: JSON.stringify({ html: '<a href="#">Dead</a>' }),
    }),
    env
  );
  assert.equal(x402Res.status, 200);
  const x402Body = await x402Res.json();
  assert.equal(x402Body.rail, "x402-usdc");
  assert.equal(x402Body.passed, false);

  // 4. Valid €19/mo Human Bearer token succeeds on /api/v1/audit/triad
  const subRes = await edgeWorker.fetch(
    new Request("https://edge.example.com/api/v1/audit/triad", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.PLAYTEST_SUBSCRIPTION_SECRET}`,
      },
      body: JSON.stringify({
        session: JSON.parse(fs.readFileSync(SI_SESSION, "utf8")),
        history: fs
          .readFileSync(SI_LEDGER, "utf8")
          .trim()
          .split(/\r?\n/)
          .map((l) => JSON.parse(l)),
      }),
    }),
    env
  );
  assert.equal(subRes.status, 200);
  const subBody = await subRes.json();
  assert.equal(subBody.rail, "stripe-subscription-eur19");
  assert.equal(subBody.decision, "SOVEREIGN_COMMIT");
});
