// Toy Vault Adapter for explore.mjs:
// Combination lock with a dead action ("wait"), an infinite-loop trap ("side-door"), and a lobby decoy ("open" early).
export const initial = { pos: "start", progress: 0 };
const SECRET = ["left", "left", "right", "left"];

export function actions() {
  return ["left", "right", "wait", "side-door", "open"];
}

export async function step(s, a) {
  if (a === "wait") return null;
  if (a === "side-door") return { state: { pos: "hall", progress: 0 }, trap: "Infinite loop without reward" };
  if (a === "open") {
    if (s.progress === SECRET.length) return { state: s, goal: true, note: "Vault unlocked" };
    return { state: { ...s, pos: "lobby" }, decoy: "Door clicks into empty lobby (decoy)", note: "Lobby decoy" };
  }
  const ok = SECRET[s.progress] === a;
  return { state: { pos: "start", progress: ok ? s.progress + 1 : 0 }, note: ok ? "Click." : undefined };
}

export const key = (s) => `${s.pos}:${s.progress}`;
