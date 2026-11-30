// 3-wheel padlock (000..999) solved instantaneously via BFS.
export const initial = { r: [0, 0, 0] };
const CODE = "471";

export function actions() {
  return ["rad1+", "rad1-", "rad2+", "rad2-", "rad3+", "rad3-", "pull"];
}

export async function step(s, a) {
  if (a === "pull") return s.r.join("") === CODE ? { state: s, goal: true, note: "Shackle unlocked" } : null;
  const i = +a[3] - 1;
  const r = [...s.r];
  r[i] = (r[i] + (a[4] === "+" ? 1 : 9)) % 10;
  return { state: { r } };
}

export const key = (s) => s.r.join("");
