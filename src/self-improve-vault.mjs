// Standalone zero-dependency SelfImproveVault (WebCrypto SHA-256 constitutional invariants,
// friction-gated semver bumps, trend regression detection, and automatic rollback).
const SCORE = { ok: 1, partial: 0.5, fail: 0 };
const MAX_LINES = 200;

export function extractInvariantBlock(text) {
  const m = String(text).match(/<!-- INVARIANT START -->([\s\S]*?)<!-- INVARIANT END -->/);
  return m ? m[1] : null;
}

export async function sha256Hex(text) {
  const normalized = String(text).replace(/\r\n/g, "\n");
  const bytes = new TextEncoder().encode(normalized);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export class SelfImproveVault {
  #state;

  constructor(state) {
    this.#state = state;
  }

  static async init(skillId, initialContent) {
    const inv = extractInvariantBlock(initialContent);
    return new SelfImproveVault({
      skillId,
      content: initialContent,
      approvedSha256: await sha256Hex(initialContent),
      invariantSha256: inv ? await sha256Hex(inv) : null,
      runs: [],
      changelog: [],
      history: {},
    });
  }

  static fromState(state) {
    return new SelfImproveVault(structuredClone(state));
  }

  exportState() {
    return structuredClone(this.#state);
  }

  currentVersion() {
    return this.#state.changelog.at(-1)?.version ?? "0.1.0";
  }

  logRun(outcome, task, friction = []) {
    if (!(outcome in SCORE)) throw new Error(`Invalid outcome '${outcome}' (expected ok, partial, fail).`);
    const id = `r${this.#state.runs.length + 1}`;
    const record = {
      id,
      ts: new Date().toISOString(),
      version: this.currentVersion(),
      task,
      outcome,
      friction,
    };
    this.#state.runs.push(record);
    return record;
  }

  snapshot() {
    const ver = this.currentVersion();
    this.#state.history[ver] = this.#state.content;
    return ver;
  }

  async bump(runId, newContent, change) {
    const run = this.#state.runs.find((r) => r.id === runId);
    if (!run) throw new Error(`Run ${runId} not found.`);
    if (!run.friction.length) throw new Error(`Run ${runId} has no friction: no evidence, no change.`);
    const prevVer = this.currentVersion();
    if (!(prevVer in this.#state.history)) {
      throw new Error(`Snapshot v${prevVer} missing: call snapshot() before bump().`);
    }
    const inv = extractInvariantBlock(newContent);
    if (this.#state.invariantSha256) {
      if (!inv || (await sha256Hex(inv)) !== this.#state.invariantSha256) {
        throw new Error("Invariant block changed or removed: mutation rejected.");
      }
    }
    const [a, b, c] = prevVer.split(".").map(Number);
    const nextVer = `${a}.${b}.${c + 1}`;
    this.#state.content = newContent;
    this.#state.approvedSha256 = await sha256Hex(newContent);
    this.#state.changelog.push({
      version: nextVer,
      date: new Date().toISOString().slice(0, 10),
      runId,
      change,
    });
    return nextVer;
  }

  evaluateTrend() {
    const byVer = new Map();
    for (const r of this.#state.runs) {
      const list = byVer.get(r.version) ?? [];
      list.push(SCORE[r.outcome]);
      byVer.set(r.version, list);
    }
    const versions = [...byVer.entries()].map(([version, scores]) => ({
      version,
      runs: scores.length,
      avgScore: scores.reduce((s, x) => s + x, 0) / scores.length,
    }));
    const prev = versions.at(-2);
    const last = versions.at(-1);
    const regression = !!(prev && last && last.runs >= 2 && last.avgScore < prev.avgScore);
    return {
      versions,
      regression,
      reason: regression
        ? `REGRESSION v${last.version} (${last.avgScore.toFixed(2)}) < v${prev.version} (${prev.avgScore.toFixed(2)})`
        : undefined,
    };
  }

  async revert() {
    if (!this.#state.changelog.length) throw new Error("Nothing to revert.");
    const prev = this.#state.changelog.length > 1 ? this.#state.changelog.at(-2).version : "0.1.0";
    const snap = this.#state.history[prev];
    if (!snap) throw new Error(`Snapshot v${prev} missing.`);
    const curVer = this.currentVersion();
    this.#state.history[curVer] = this.#state.content;
    this.#state.content = snap;
    this.#state.approvedSha256 = await sha256Hex(snap);
    const [a, b, c] = curVer.split(".").map(Number);
    const nextVer = `${a}.${b}.${c + 1}`;
    this.#state.changelog.push({
      version: nextVer,
      date: new Date().toISOString().slice(0, 10),
      runId: this.#state.runs.at(-1)?.id ?? "-",
      change: `REVERT to v${prev} (trend regression)`,
    });
    return nextVer;
  }

  async checkIntegrity(maxLines = MAX_LINES) {
    const errors = [];
    const t = this.#state.content;
    const fm = t.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fm) errors.push("frontmatter missing");
    else {
      if (!/^name:\s*\S/m.test(fm[1])) errors.push("frontmatter: name missing");
      if (!/^description:\s*\S/m.test(fm[1])) errors.push("frontmatter: description missing");
    }
    const lines = t.split("\n").length;
    if (lines > maxLines) errors.push(`Content ${lines} lines > budget ${maxLines}`);
    const actualSha = await sha256Hex(t);
    if (actualSha !== this.#state.approvedSha256) {
      errors.push("Content changed without bump (unlogged edit)");
    }
    if (this.#state.invariantSha256) {
      const inv = extractInvariantBlock(t);
      if (!inv) errors.push("invariant block removed");
      else if ((await sha256Hex(inv)) !== this.#state.invariantSha256) {
        errors.push("invariant block changed");
      }
    }
    return { ok: errors.length === 0, errors, lines };
  }
}
