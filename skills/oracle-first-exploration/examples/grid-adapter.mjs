// Inlined 2D Grid State-Space Fixture (W x W cells) for heap-guard & checkpoint resume verification.
// At W=700, BFS visits W*W - 1 = 489,999 states before reaching the bottom-right goal (699, 699).
const W = Math.max(2, Number(process.env.W || 25));

export const initial = { x: 0, y: 0 };

export function actions() {
  return ["right", "down"];
}

export async function step(s, a) {
  const x = a === "right" ? s.x + 1 : s.x;
  const y = a === "down" ? s.y + 1 : s.y;
  if (x >= W || y >= W) return null;
  if (x === W - 1 && y === W - 1) {
    return { state: { x, y }, goal: true, note: `Reached (${x},${y})` };
  }
  return { state: { x, y } };
}

export const key = (s) => `${s.x},${s.y}`;
