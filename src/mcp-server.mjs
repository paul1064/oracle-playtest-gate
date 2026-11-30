#!/usr/bin/env node
// Zero-dependency MCP stdio server + SEP-1865 MCP App resource (`ui://oracle-playtest-gate/inspector.html`).
// Tool definitions are deterministically sorted to preserve LLM prompt-cache prefixes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditHtmlSource } from "./playtest-lint.mjs";
import { exploreOracle } from "./oracle-explorer.mjs";
import { evaluatePredictions } from "./calibrate.mjs";
import { computeSovereignIntegral } from "./si-algo.mjs";
import { xrayRepo, renderXraySvg } from "./xray.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const APP_RESOURCE_URI = "ui://oracle-playtest-gate/inspector.html";
export const APP_HTML_PATH = path.join(__dirname, "ui", "playtest-inspector.html");

const INLINE_UI_META = {
  ui: { resourceUri: APP_RESOURCE_URI, visibility: ["model", "app"] },
};

const PANE_UI_META = {
  ui: { resourceUri: APP_RESOURCE_URI, visibility: ["model", "app"] },
  "com.google.antigravity/ui": {
    entrypoints: [
      { type: "aux_pane", title: "Oracle Playtest Inspector" },
      { type: "global", title: "Oracle Playtest Inspector" },
    ],
  },
};

const DEMO_VAULT_ADAPTER = {
  initial: { pos: "start", progress: 0 },
  actions: () => ["left", "right", "wait", "side-door", "open"],
  step: async (s, a) => {
    if (a === "wait") return null;
    if (a === "side-door") return { state: { pos: "hall", progress: 0 }, trap: "Infinite loop without reward" };
    if (a === "open") {
      if (s.progress === 4) return { state: s, goal: true, note: "Vault unlocked" };
      return { state: { ...s, pos: "lobby" }, decoy: "Lobby decoy: clicks open before code entered" };
    }
    const secret = ["left", "left", "right", "left"];
    const ok = secret[s.progress] === a;
    return { state: { pos: "start", progress: ok ? s.progress + 1 : 0 }, note: ok ? `Step ${s.progress + 1}/4` : "Reset" };
  },
  key: (s) => `${s.pos}:${s.progress}`,
};

export const TOOLS = [
  {
    name: "brier_calibrate",
    description: "Evaluate settled prediction records (JSON array) using Brier score, brier_delta vs baseline, and Paper-to-Real eligibility.",
    inputSchema: {
      type: "object",
      properties: {
        minSettled: { type: "number", description: "Minimum settled predictions required for REAL_ELIGIBLE (default 10)." },
        records: {
          type: "array",
          description: "Prediction objects with category, prob, ref_prob, outcome (0|1), and max_loss.",
          items: { type: "object" },
        },
      },
      required: ["records"],
    },
  },
  {
    name: "open_playtest_inspector",
    description: "Open the interactive Oracle Playtest & State-Graph MCP App inspector with live trap/decoy exploration and UX audit.",
    _meta: PANE_UI_META,
    inputSchema: {
      type: "object",
      properties: {
        includeSampleBugs: { type: "boolean", description: "Include sample Fresh-Eyes UX findings for demonstration." },
      },
    },
  },
  {
    name: "oracle_explore_state",
    description: "Run headless BFS state-space exploration on a declarative finite-state spec or preset, detecting shortest goal path, traps, decoys, and dead actions.",
    _meta: INLINE_UI_META,
    inputSchema: {
      type: "object",
      properties: {
        maxDepth: { type: "number", description: "Maximum BFS search depth (default 10)." },
        maxNodes: { type: "number", description: "Maximum states to visit (default 2000)." },
        transitions: {
          type: "array",
          description: "Optional declarative transitions [{from, action, to, goal?, trap?, decoy?, cost?}]. Uses demo vault puzzle if omitted.",
          items: { type: "object" },
        },
        initialState: { type: "string", description: "Initial state id when transitions are provided (default 'start')." },
      },
    },
  },
  {
    name: "playtest_audit_html",
    description: "Audit HTML/JS source for Fresh-Eyes UX traps (dead links, QWERTZ dead-key shortcuts, terminal focus loss, unvalidated placeholders, and anti-slop layout issues).",
    _meta: INLINE_UI_META,
    inputSchema: {
      type: "object",
      properties: {
        fileName: { type: "string", description: "Logical file name for reporting (default 'index.html')." },
        html: { type: "string", description: "Raw HTML/JS markup to audit." },
      },
      required: ["html"],
    },
  },
  {
    name: "repo_xray_map",
    description: "Generate a read-only repository hotspot, CI, skill invariant, and redacted secret map (plus optional SVG diagram).",
    inputSchema: {
      type: "object",
      properties: {
        directory: { type: "string", description: "Target directory path (default '.')." },
        includeSvg: { type: "boolean", description: "Include deterministic SVG architecture card." },
      },
    },
  },
  {
    name: "si_triad_gate",
    description: "Evaluate a Proposal x Syzygos Critique x Independent Verifier triad session with collusion detection and Brier/Goodhart drift gating.",
    _meta: INLINE_UI_META,
    inputSchema: {
      type: "object",
      properties: {
        history: { type: "array", items: { type: "object" }, description: "Optional settled prediction history." },
        loopMode: { type: "string", enum: ["out", "on", "in"], description: "Human loop topology (default 'on')." },
        minSettled: { type: "number", description: "Minimum settled predictions before leaving paper phase (default 10)." },
        session: { type: "object", description: "Triad session object {proposal, critique, verification, verifier_meta}." },
      },
      required: ["session"],
    },
  },
].sort((a, b) => a.name.localeCompare(b.name));

export async function handleRpcRequest(req) {
  const { id, method, params = {} } = req;

  if (method === "notifications/initialized" || method?.startsWith("notifications/")) {
    return null;
  }

  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: params.protocolVersion || "2024-11-05",
        capabilities: {
          tools: {},
          resources: {},
        },
        serverInfo: {
          name: "oracle-playtest-gate",
          version: "1.0.0",
        },
      },
    };
  }

  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
  }

  if (method === "resources/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        resources: [
          {
            uri: APP_RESOURCE_URI,
            name: "Oracle Playtest & State-Graph Inspector",
            description: "Interactive SEP-1865 MCP App displaying BFS state graphs, traps, decoys, Fresh-Eyes UX findings, and Sovereign Integral verdicts.",
            mimeType: "text/html;profile=mcp-app",
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      },
    };
  }

  if (method === "resources/read") {
    if (params.uri !== APP_RESOURCE_URI) {
      return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown resource URI: ${params.uri}` } };
    }
    const html = fs.readFileSync(
      process.env.ORACLE_PLAYTEST_APP_HTML ? path.resolve(process.env.ORACLE_PLAYTEST_APP_HTML) : APP_HTML_PATH,
      "utf8"
    );
    return {
      jsonrpc: "2.0",
      id,
      result: {
        contents: [
          {
            uri: APP_RESOURCE_URI,
            mimeType: "text/html;profile=mcp-app",
            text: html,
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      },
    };
  }

  if (method === "tools/call") {
    const { name, arguments: args = {} } = params;
    try {
      if (name === "open_playtest_inspector") {
        const exploration = await exploreOracle(DEMO_VAULT_ADAPTER, { maxDepth: 8, maxNodes: 500 });
        const sampleHtml = args.includeSampleBugs
          ? `<div class="terminal"><input type="text" id="cmd"></div><a href="#">Submit</a>`
          : `<div class="terminal" onclick="if(!window.getSelection().toString()) cmd.focus()"><input type="text" id="cmd"></div>`;
        const findings = auditHtmlSource(sampleHtml, "demo.html");
        const triad = computeSovereignIntegral({
          session: {
            proposal: { summary: "Release gate verification", confidence: 0.88, max_loss: 10, invariants_ok: true, domain: "objective" },
            critique: [{ id: "c1", severity: "minor", claim: "Verify QWERTZ shortcut fallback", evidence: "playtest-lint" }],
            verification: [{ critique_id: "c1", confirmed: false, reason: "Ctrl+K primary shortcut verified", oracle_backed: true }],
            verifier_meta: { independent_invariants_ok: true },
          },
        });
        const structuredContent = { activePanel: args.includeSampleBugs ? "playtest" : "graph", exploration, findings, triad };
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(structuredContent, null, 2) }],
            structuredContent,
          },
        };
      }

      if (name === "playtest_audit_html") {
        const findings = auditHtmlSource(String(args.html || ""), args.fileName || "index.html");
        const structuredContent = {
          activePanel: "playtest",
          passed: !findings.some((f) => f.severity === "HOCH"),
          findings,
        };
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(structuredContent, null, 2) }],
            structuredContent,
          },
        };
      }

      if (name === "oracle_explore_state") {
        let adapter = DEMO_VAULT_ADAPTER;
        if (Array.isArray(args.transitions) && args.transitions.length > 0) {
          const allActions = [...new Set(args.transitions.map((t) => String(t.action)))];
          adapter = {
            initial: String(args.initialState || "start"),
            actions: () => allActions,
            step: async (s, a) => {
              const hit = args.transitions.find((t) => String(t.from) === s && String(t.action) === a);
              if (!hit) return null;
              return {
                state: String(hit.to ?? s),
                goal: Boolean(hit.goal),
                trap: hit.trap ? String(hit.trap) : undefined,
                decoy: hit.decoy ? String(hit.decoy) : undefined,
                cost: typeof hit.cost === "number" ? hit.cost : 1,
                note: hit.note ? String(hit.note) : undefined,
              };
            },
            key: (s) => String(s),
          };
        }
        const exploration = await exploreOracle(adapter, {
          maxDepth: Number(args.maxDepth) || 10,
          maxNodes: Number(args.maxNodes) || 2000,
        });
        const structuredContent = { activePanel: "graph", exploration };
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(exploration, null, 2) }],
            structuredContent,
          },
        };
      }

      if (name === "brier_calibrate") {
        const report = evaluatePredictions(Array.isArray(args.records) ? args.records : [], {
          minSettled: Number(args.minSettled) || 10,
        });
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(report, null, 2) }], structuredContent: report },
        };
      }

      if (name === "si_triad_gate") {
        const triad = computeSovereignIntegral({
          session: args.session || {},
          history: Array.isArray(args.history) ? args.history : [],
          loopMode: args.loopMode || "on",
          minSettled: Number(args.minSettled) || 10,
        });
        const structuredContent = { activePanel: "triad", triad };
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(triad, null, 2) }], structuredContent },
        };
      }

      if (name === "repo_xray_map") {
        const info = xrayRepo(args.directory || ".");
        const payload = args.includeSvg ? { ...info, svg: renderXraySvg(info) } : info;
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }], structuredContent: payload },
        };
      }

      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${name}` } };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
        },
      };
    }
  }

  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
}

export function startMcpServer() {
  let buf = "";
  let chain = Promise.resolve();

  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buf += chunk;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      chain = chain.then(async () => {
        let parsed;
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          process.stdout.write(
            JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n"
          );
          return;
        }
        if (Array.isArray(parsed)) {
          const batchRes = [];
          for (const item of parsed) {
            const r = await handleRpcRequest(item);
            if (r) batchRes.push(r);
          }
          if (batchRes.length) process.stdout.write(JSON.stringify(batchRes) + "\n");
        } else {
          const res = await handleRpcRequest(parsed);
          if (res) process.stdout.write(JSON.stringify(res) + "\n");
        }
      });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  startMcpServer();
}
