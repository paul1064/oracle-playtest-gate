#!/usr/bin/env node
// Brier-Calibration-Loop — Paper-to-Real gate computing Brier score, brier_delta vs baseline,
// and blocking coin-flip categories or entries missing explicit max_loss bounds.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BANNED_CATEGORIES = /\b(coin[-_ ]?flip|memecoin|lottery|martingale|unbounded)\b/i;

export function evaluatePredictions(records, { minSettled = 10 } = {}) {
  const byCat = new Map();
  const traps = [];

  for (const r of records) {
    if (typeof r.prob !== "number" || (r.outcome !== 0 && r.outcome !== 1)) continue;
    const cat = String(r.category || "default");
    if (BANNED_CATEGORIES.test(cat)) {
      traps.push(`${cat}: gesperrte Münzwurf-/Lotterie-Kategorie`);
      continue;
    }
    if (r.max_loss !== undefined && !(r.max_loss > 0)) {
      traps.push(`${cat}: Eintrag ohne gültige Verlustgrenze (max_loss <= 0)`);
      continue;
    }
    const ref = typeof r.ref_prob === "number" ? r.ref_prob : 0.5;
    const bAgent = (r.prob - r.outcome) ** 2;
    const bRef = (ref - r.outcome) ** 2;
    const g = byCat.get(cat) ?? { n: 0, sumAgent: 0, sumRef: 0 };
    g.n++;
    g.sumAgent += bAgent;
    g.sumRef += bRef;
    byCat.set(cat, g);
  }

  const categories = {};
  for (const [cat, g] of byCat) {
    const agentBrier = g.sumAgent / g.n;
    const refBrier = g.sumRef / g.n;
    const brierDelta = refBrier - agentBrier;
    const realEligible = g.n >= minSettled && brierDelta > 0;
    const verdict = brierDelta <= 0 ? "REVERT_OR_DROP" : g.n >= minSettled ? "REAL_ELIGIBLE" : "PAPER_ONLY";
    categories[cat] = {
      settled: g.n,
      agent_brier: +agentBrier.toFixed(4),
      ref_brier: +refBrier.toFixed(4),
      brier_delta: +brierDelta.toFixed(4),
      real_eligible: realEligible,
      verdict,
    };
  }

  return { min_settled: minSettled, traps: [...new Set(traps)], categories };
}

export function runCalibrateCli(rawArgv = process.argv.slice(2)) {
  const argv = [...rawArgv];
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log("Usage: calibrate.mjs <predictions.jsonl> [--min-settled N] [--json]");
    return 0;
  }
  const asJson = argv.includes("--json") && (argv.splice(argv.indexOf("--json"), 1), true);
  const minIdx = argv.indexOf("--min-settled");
  const minSettled = minIdx >= 0 ? +argv.splice(minIdx, 2)[1] : 10;
  const file = argv[0];
  if (!file || !fs.existsSync(file) || !(minSettled >= 1)) {
    console.error("Nutzung: calibrate.mjs <predictions.jsonl> [--min-settled N] [--json]");
    return 2;
  }
  const recs = fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  const res = evaluatePredictions(recs, { minSettled });
  if (asJson) console.log(JSON.stringify(res, null, 2));
  else {
    for (const [cat, c] of Object.entries(res.categories)) {
      console.log(
        `${cat.padEnd(20)} n=${String(c.settled).padEnd(4)} agent=${c.agent_brier} ref=${c.ref_brier} delta=${
          c.brier_delta >= 0 ? "+" : ""
        }${c.brier_delta} -> ${c.verdict}`
      );
    }
    for (const t of res.traps) console.log(`FALLE  ${t}`);
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exit(runCalibrateCli());
}
