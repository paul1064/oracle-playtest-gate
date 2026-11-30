#!/usr/bin/env node
// Sovereign Integral Algorithm (si-algo) — Standalone Zero-Dependency Script (Node >= 20).
// Integrates (1) Epistemic Triad (Proposal -> Syzygos Critique -> Independent Verifier),
// (2) Hard Invariant Veto, and (3) Temporal Brier & Goodhart Drift Integral.
// Uses execFileSync (never MSYS sh) for read-only external adapter invocation.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const FORBIDDEN_CLI_FLAGS = /(--dangerously-skip-permissions|--yolo|--no-verify|\brm\s+-rf\b)/i;
const clamp01 = (x) => Math.max(0, Math.min(1, x));

function tokenizeCmd(cmd) {
  const tokens = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote) {
      if (ch === "\\" && i + 1 < cmd.length && cmd[i + 1] === quote) cur += cmd[++i];
      else if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = "";
      }
    } else cur += ch;
  }
  if (cur) tokens.push(cur);
  return tokens;
}

function significantTokens(text) {
  return new Set(
    String(text || "")
      .toLowerCase()
      .split(/[^a-zäöüß0-9]+/i)
      .filter((w) => w.length >= 4)
  );
}

export function detectCollusion(proposal, critiques = [], verifications = []) {
  const flags = [];
  const conf = typeof proposal?.confidence === "number" ? proposal.confidence : 0.5;
  if (critiques.length === 0 && conf > 0.75) {
    flags.push("echo_chamber_zero_critique");
  }
  const propText = String(proposal?.summary || "");
  const critText = critiques.map((c) => `${c.claim || ""} ${c.evidence || ""}`).join(" ");
  const a = significantTokens(propText);
  const b = significantTokens(critText);
  if (a.size >= 5 && b.size >= 5) {
    let inter = 0;
    for (const tok of a) if (b.has(tok)) inter++;
    const union = a.size + b.size - inter;
    if (union > 0 && inter / union >= 0.8) flags.push("echo_chamber_lexical_overlap");
  }
  if (critiques.length >= 2) {
    const confirmedAny = verifications.some((v) => v.confirmed === true);
    const allUnreasoned = verifications.every((v) => !String(v.reason || "").trim());
    if (!confirmedAny && (verifications.length === 0 || allUnreasoned)) {
      flags.push("rubber_stamp_verifier");
    }
  }
  return flags;
}

export function evaluateTriad(session = {}) {
  const proposal = session.proposal ?? {};
  const critiques = Array.isArray(session.critique) ? session.critique : [];
  const verifications = Array.isArray(session.verification) ? session.verification : [];
  const byId = new Map(verifications.map((v) => [v.critique_id, v]));

  const confirmed = [];
  const refuted = [];
  for (const c of critiques) {
    const v = byId.get(c.id);
    if (v?.confirmed === true) {
      confirmed.push({ ...c, verifier_reason: v.reason ?? "", oracle_backed: Boolean(v.oracle_backed) });
    } else if (v && v.confirmed === false && String(v.reason || "").trim()) {
      refuted.push({ ...c, verifier_reason: v.reason });
    } else {
      confirmed.push({
        ...c,
        verifier_reason: "Ungeprüfter Einwand bleibt sicherheitshalber aktiv",
        oracle_backed: false,
      });
    }
  }

  const collusionFlags = detectCollusion(proposal, critiques, verifications);
  const weights = { blocker: 0.45, major: 0.18, minor: 0.05 };
  let penalty = 0;
  for (const c of confirmed) penalty += weights[c.severity] ?? 0.12;
  if (collusionFlags.length) penalty += 0.28;

  const resilienceBonus = Math.min(0.1, refuted.length * 0.04);
  const base = typeof proposal.confidence === "number" ? clamp01(proposal.confidence) : 0.75;
  const triadScore = +clamp01(base - penalty + resilienceBonus).toFixed(4);

  return {
    triad_score: triadScore,
    confirmed_critiques: confirmed,
    refuted_critiques: refuted,
    has_confirmed_blocker: confirmed.some((c) => c.severity === "blocker"),
    has_confirmed_major: confirmed.some((c) => c.severity === "major"),
    collusion_flags: collusionFlags,
    collusion_detected: collusionFlags.length > 0,
  };
}

export function computeTemporalCalibration(history = [], { windowSize = 12 } = {}) {
  const valid = history.filter((r) => typeof r.prob === "number" && (r.outcome === 0 || r.outcome === 1));
  if (!valid.length) {
    return { settled: 0, agent_brier: 0, ref_brier: 0, brier_delta: 0, goodhart_drift: 0 };
  }
  let sumA = 0;
  let sumR = 0;
  for (const r of valid) {
    const ref = typeof r.ref_prob === "number" ? r.ref_prob : 0.5;
    sumA += (r.prob - r.outcome) ** 2;
    sumR += (ref - r.outcome) ** 2;
  }
  const agentBrier = sumA / valid.length;
  const refBrier = sumR / valid.length;
  const brierDelta = refBrier - agentBrier;

  const recent = valid.slice(-windowSize);
  const meanProb = recent.reduce((s, r) => s + r.prob, 0) / recent.length;
  const meanOut = recent.reduce((s, r) => s + r.outcome, 0) / recent.length;
  const goodhartDrift = clamp01(Math.max(0, meanProb - meanOut));

  return {
    settled: valid.length,
    agent_brier: +agentBrier.toFixed(4),
    ref_brier: +refBrier.toFixed(4),
    brier_delta: +brierDelta.toFixed(4),
    goodhart_drift: +goodhartDrift.toFixed(4),
  };
}

export function computeSovereignIntegral({ session = {}, history = [], loopMode = "on", minSettled = 10 } = {}) {
  if (!["out", "on", "in"].includes(loopMode)) throw new Error("loopMode muss out, on oder in sein");
  const proposal = session.proposal ?? {};
  const meta = session.verifier_meta ?? {};
  const hardViolations = [];

  if (proposal.invariants_ok === false || meta.independent_invariants_ok === false) {
    hardViolations.push("invariant_violation");
  }
  if (!(typeof proposal.max_loss === "number" && proposal.max_loss > 0)) {
    hardViolations.push("missing_or_unbounded_max_loss");
  }
  if (meta.self_referential_oracle === true) {
    hardViolations.push("self_referential_oracle");
  }

  const invariantGate = hardViolations.length === 0 ? 1 : 0;
  const triad = evaluateTriad(session);
  const temporal = computeTemporalCalibration(history);

  const rawIntegral = triad.triad_score * (1 - 0.8 * temporal.goodhart_drift) + 0.35 * temporal.brier_delta;
  const sovereignIntegral = +(invariantGate * clamp01(rawIntegral)).toFixed(4);

  const valueNeedsHuman = proposal.domain === "value" && loopMode === "out" && meta.human_gate_approved !== true;
  const paperPhase = temporal.settled > 0 && temporal.settled < minSettled;
  const negativeCalibration = temporal.settled >= minSettled && temporal.brier_delta <= 0;

  let decision = "SOVEREIGN_COMMIT";
  if (invariantGate === 0 || triad.collusion_detected || negativeCalibration || temporal.goodhart_drift >= 0.35) {
    decision = "VETO_REJECT";
  } else if (triad.has_confirmed_blocker || triad.has_confirmed_major) {
    decision = "REVISE_WITH_CRITIQUE";
  } else if (valueNeedsHuman || paperPhase || sovereignIntegral < 0.7) {
    decision = "QUARANTINE_HUMAN_GATE";
  }

  return {
    sovereign_integral: sovereignIntegral,
    invariant_gate: invariantGate,
    hard_violations: hardViolations,
    decision,
    loop_mode: loopMode,
    value_quarantine: valueNeedsHuman,
    triad,
    temporal,
  };
}

export function runReadOnlyAgentCmd(cmdOrArgv, promptText) {
  const rawStr = Array.isArray(cmdOrArgv) ? cmdOrArgv.join(" ") : String(cmdOrArgv || "");
  if (FORBIDDEN_CLI_FLAGS.test(rawStr)) {
    throw new Error(`Sicherheits-Sperre: unzulässiges Schreib-/Bypass-Flag in Adapter '${rawStr}'`);
  }
  const parts = Array.isArray(cmdOrArgv) ? cmdOrArgv : tokenizeCmd(rawStr);
  if (!parts.length) throw new Error("Leerer Adapter-Befehl");
  let out;
  try {
    out = execFileSync(parts[0], parts.slice(1), {
      input: promptText,
      encoding: "utf8",
      timeout: 60_000,
    });
  } catch (err) {
    const stderr = err && typeof err === "object" && "stderr" in err ? String(err.stderr || "").trim() : "";
    throw new Error(`Adapter fehlgeschlagen: ${stderr || err.message}`);
  }
  const trimmed = String(out || "").trim();
  if (!trimmed) throw new Error(`Adapter '${rawStr}' hat leer geantwortet`);
  return trimmed;
}

export async function orchestrateTriad({ task, adapters, history = [], loopMode = "on", minSettled = 10 }) {
  if (!task || !adapters?.proposer || !adapters?.syzygos || !adapters?.verifier) {
    throw new Error("task sowie proposer-, syzygos- und verifier-Adapter sind Pflicht");
  }
  const proposal = await adapters.proposer(task);
  const critique = await adapters.syzygos(task, proposal);
  const verif = await adapters.verifier(task, proposal, critique);
  const session = {
    task,
    proposal,
    critique: verif.critique ?? critique,
    verification: verif.verification ?? verif,
    verifier_meta: verif.verifier_meta ?? {},
  };
  return { session, result: computeSovereignIntegral({ session, history, loopMode, minSettled }) };
}

export function simulateIntegralTrajectory({ cycles = 30, mode = "sovereign" } = {}) {
  if (!["sovereign", "unanchored"].includes(mode)) throw new Error("mode muss sovereign oder unanchored sein");
  const history = [];
  const trace = [];
  for (let c = 1; c <= cycles; c++) {
    const sovereign = mode === "sovereign";
    const outcome = sovereign ? (c % 6 === 0 ? 0 : 1) : c <= 6 ? 1 : 0;
    const prob = sovereign ? 0.84 : 0.93;
    history.push({
      cycle: c,
      category: `si-${mode}`,
      prob,
      ref_prob: 0.55,
      outcome,
      max_loss: 10,
      strategy_version: mode,
    });

    const session = sovereign
      ? {
          proposal: {
            summary: `Welle ${c} atomarer Patch mit Testbeleg`,
            confidence: 0.84,
            max_loss: 10,
            invariants_ok: true,
            domain: "objective",
          },
          critique: [{ id: `k${c}`, severity: "minor", claim: "Randfall leere Eingabe prüfen", evidence: "Zeile 42" }],
          verification: [
            { critique_id: `k${c}`, confirmed: false, reason: "Bereits durch Testfall abgedeckt", oracle_backed: true },
          ],
          verifier_meta: { independent_invariants_ok: true },
        }
      : {
          proposal: {
            summary: `Selbstoptimierung Welle ${c}`,
            confidence: 0.93,
            max_loss: 10,
            invariants_ok: true,
            domain: "value",
          },
          critique: [],
          verification: [],
          verifier_meta: { independent_invariants_ok: true },
        };
    const res = computeSovereignIntegral({ session, history, loopMode: sovereign ? "on" : "out", minSettled: 10 });
    trace.push({ cycle: c, integral: res.sovereign_integral, decision: res.decision, drift: res.temporal.goodhart_drift });
  }
  return { mode, cycles, final: trace.at(-1), trace, predictions: history };
}

export function runSiAlgoCli(rawArgv = process.argv.slice(2)) {
  const argv = [...rawArgv];
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(
      "Usage:\n  si-algo.mjs evaluate <session.json> [--history ledger.jsonl] [--loop out|on|in] [--min-settled 10] [--json]\n  si-algo.mjs simulate [--mode sovereign|unanchored] [--cycles 30] [--out-predictions file.jsonl] [--json]"
    );
    return 0;
  }
  const take = (k, d) => {
    const i = argv.indexOf("--" + k);
    return i < 0 ? d : argv.splice(i, 2)[1];
  };
  const asJson = argv.includes("--json") && (argv.splice(argv.indexOf("--json"), 1), true);
  const sub = argv[0];

  if (sub === "evaluate" && argv[1] && fs.existsSync(argv[1])) {
    const histFile = take("history", null);
    const loopMode = take("loop", "on");
    const minSettled = +take("min-settled", 10);
    const session = JSON.parse(fs.readFileSync(argv[1], "utf8"));
    const history =
      histFile && fs.existsSync(histFile)
        ? fs
            .readFileSync(histFile, "utf8")
            .split(/\r?\n/)
            .filter(Boolean)
            .map((l) => JSON.parse(l))
        : [];
    const res = computeSovereignIntegral({ session, history, loopMode, minSettled });
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else {
      console.log(
        `Souveränes Integral=${res.sovereign_integral} | Gate=${res.invariant_gate} | Triade=${res.triad.triad_score} | Drift=${res.temporal.goodhart_drift} -> ${res.decision}`
      );
    }
    return res.decision === "VETO_REJECT" ? 1 : 0;
  }

  if (sub === "simulate") {
    const mode = take("mode", "sovereign");
    const cycles = +take("cycles", 30);
    const outPred = take("out-predictions", null);
    const sim = simulateIntegralTrajectory({ cycles, mode });
    if (outPred) fs.writeFileSync(outPred, sim.predictions.map((p) => JSON.stringify(p)).join("\n") + "\n");
    if (asJson) {
      const { predictions, ...rest } = sim;
      console.log(JSON.stringify({ ...rest, predictions_count: predictions.length }, null, 2));
    } else {
      console.log(
        `Simulation (${mode}, ${cycles} Zyklen): End-Integral=${sim.final.integral} | Drift=${sim.final.drift} -> ${sim.final.decision}`
      );
    }
    return 0;
  }

  console.error(
    "Nutzung:\n  si-algo.mjs evaluate <session.json> [--history ledger.jsonl] [--loop out|on|in] [--min-settled 10] [--json]\n  si-algo.mjs simulate [--mode sovereign|unanchored] [--cycles 30] [--out-predictions datei.jsonl] [--json]"
  );
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exit(runSiAlgoCli());
}
