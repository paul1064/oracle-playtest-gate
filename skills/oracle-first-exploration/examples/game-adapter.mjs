// Weighted A* Game Map Adapter: swamp (~) costs 5, pit (O) is a trap, Manhattan heuristic guides A*.
// BFS finds shortest step count (9, cost 21); A* finds cheapest cost path (cost 15).
const MAP = [
  "S..~~~...G",
  ".######.#.",
  "...#O#....",
  "..........",
];
const W = MAP[0].length;
const H = MAP.length;
const find = (ch) => {
  for (let y = 0; y < H; y++) {
    const x = MAP[y].indexOf(ch);
    if (x >= 0) return { x, y };
  }
};
const G = find("G");
const DIRS = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };

export const initial = find("S");
export const actions = () => Object.keys(DIRS);
export const key = (p) => `${p.x},${p.y}`;
export const heuristic = (p) => Math.abs(p.x - G.x) + Math.abs(p.y - G.y);

export async function step(p, d) {
  const x = p.x + DIRS[d][0];
  const y = p.y + DIRS[d][1];
  const c = MAP[y]?.[x];
  if (c === undefined || c === "#") return null;
  if (c === "O") return { state: { x, y }, trap: "Pitfall trap" };
  if (c === "G") return { state: { x, y }, goal: true, note: "Exit reached", cost: 1 };
  return { state: { x, y }, cost: c === "~" ? 5 : 1 };
}
