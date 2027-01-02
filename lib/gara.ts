// ガラ回し：最後が留守の人を、留守が古い順に続けてかける（順番は端末に保存）
const KEY = "gara";
export type Gara = { ids: string[]; names: Record<string, string> };

export function garaGet(): Gara | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Gara | null;
  } catch {
    return null;
  }
}
export function garaSet(g: Gara | null) {
  try {
    if (g) sessionStorage.setItem(KEY, JSON.stringify(g));
    else sessionStorage.removeItem(KEY);
  } catch {}
}
// 今の人の次（いなければ null）
export function garaNext(id: string): string | null {
  const g = garaGet();
  if (!g) return null;
  const i = g.ids.indexOf(id);
  return i >= 0 && i + 1 < g.ids.length ? g.ids[i + 1] : null;
}
export function garaPos(id: string): { i: number; n: number } | null {
  const g = garaGet();
  if (!g) return null;
  const i = g.ids.indexOf(id);
  return i >= 0 ? { i: i + 1, n: g.ids.length } : null;
}
