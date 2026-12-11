// オリテ（複数回）・リーダー紹介（日時＋リーダー名を複数）を1つの文字列で持つ
//   オリテ：第一回：12/10 14:00~、第二回：12/30 12:00~
//   リーダー紹介：12/20 14:00~豊嶋、根岸/12/28 15:00~中村
import { toIsoDate } from "@/lib/supabase";

export type Slot = { date: string; time: string; names: string }; // date=YYYY-MM-DD, time=HH:MM

const KAN = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
const kan = (n: number) => (n <= 10 ? KAN[n] : n < 20 ? "十" + KAN[n - 10] : String(n));
const md = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${m}/${d}`;
};
const when = (s: Slot) => `${md(s.date)}${s.time ? ` ${s.time}~` : ""}`;

const RE = /(?:(\d{4})[\/年])?(\d{1,2})[\/月](\d{1,2})日?(?:[(（][^)）]*[)）])?\s*(?:(\d{1,2})[:：](\d{2}))?\s*[~〜～]?\s*/;

function one(m: RegExpMatchArray, names = ""): Slot {
  const date = toIsoDate(`${m[1] ? m[1] + "/" : ""}${m[2]}/${m[3]}`);
  const time = m[4] ? `${m[4].padStart(2, "0")}:${m[5]}` : "";
  return { date, time, names: names.trim() };
}

export function parseSlots(v: string | null | undefined, leaders: boolean): Slot[] {
  const s = (v ?? "").normalize("NFKC").trim();
  if (!s) return [];
  if (!leaders) {
    return s
      .split(/[、,]/)
      .map((seg) => seg.match(RE))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => one(m));
  }
  const out: Slot[] = [];
  const g = new RegExp(RE.source + "(.*?)(?=\\/\\d{1,2}\\/\\d{1,2}|$)", "g");
  for (const m of s.matchAll(g)) out.push(one(m, m[6] ?? ""));
  return out;
}

export function formatSlots(slots: Slot[], leaders: boolean): string {
  const ok = slots.filter((s) => s.date);
  if (leaders) return ok.map((s) => `${when(s)}${s.time ? "" : s.names ? "~" : ""}${s.names.trim()}`).join("/");
  return ok.map((s, i) => `第${kan(i + 1)}回：${when(s)}`).join("、");
}
