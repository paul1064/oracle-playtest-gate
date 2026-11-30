// Text-map Labyrinth: S start, Z goal, # wall, G pit trap.
const MAP = [
  "S.#....",
  ".##.##.",
  "...G...",
  ".#####.",
  "......Z",
];
const find = (c) => {
  for (let y = 0; y < MAP.length; y++) {
    const x = MAP[y].indexOf(c);
    if (x >= 0) return { x, y };
  }
};
const DIR = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] };
export const initial = find("S");

export function actions() {
  return Object.keys(DIR);
}

export async function step(s, a) {
  const [dx, dy] = DIR[a];
  const x = s.x + dx;
  const y = s.y + dy;
  const c = MAP[y]?.[x];
  if (c === undefined || c === "#") return null;
  if (c === "G") return { state: { x, y }, trap: "Pit – no way out" };
  return { state: { x, y }, goal: c === "Z" };
}

export const key = (s) => `${s.x},${s.y}`;
