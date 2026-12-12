// ガイズマスタ（VS入社済み）・ブラックリストに載っている人かを調べる
// 元のスプシは閲覧のみなので、AntraceがIMPORTRANGEで取り込んだ中継スプシをGAS経由で読む
import { callGas } from "@/lib/gas";

export type GuysData = {
  master: string[][]; // [姓名, 旧氏名, ステータス, ポジション, 入社日, 退職日, ガイズコード]
  black: string[][]; // [苗字, 名前, 苗字カナ, 名前カナ, 電話, 年齢, 媒体, ステータス, 理由, 詳細, 記入者, 日付]
};
export type GuysHit = { kind: "VS入社済み" | "ブラックリスト投入済み"; name: string; matches: string[]; info: string };

const nm = (s?: string | null) => String(s ?? "").replace(/[\s　・]/g, "");
// ひらがな→カタカナ、小書き・長音の揺れはそのまま
const kata = (s?: string | null) => nm(s).replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
const phoneOf = (s?: string | null) => {
  let d = String(s ?? "").replace(/\D/g, "");
  if (/^81[1-9]/.test(d) && (d.length === 11 || d.length === 12)) d = "0" + d.slice(2);
  return d.length === 10 && /^[789]/.test(d) ? "0" + d : d;
};

let memo: { at: number; data: GuysData } | null = null;
export async function loadGuys(): Promise<GuysData> {
  if (memo && Date.now() - memo.at < 60_000) return memo.data; // 1分はそのまま使う（フォーム送信はほぼ即時に反映）
  const { json } = await callGas({ action: "guys" });
  if (json.error) throw new Error(String(json.error));
  const data = { master: (json.master as string[][]) ?? [], black: (json.black as string[][]) ?? [] };
  memo = { at: Date.now(), data };
  return data;
}

export function matchGuys(p: { name_kanji?: string | null; name_kana?: string | null; phone?: string | null }, d: GuysData): GuysHit[] {
  const name = nm(p.name_kanji);
  const kana = kata(p.name_kana);
  const phone = phoneOf(p.phone);
  const hits: GuysHit[] = [];
  for (const r of d.master) {
    const [full, old, status, pos, joined, left, code] = r;
    const m: string[] = [];
    if (name.length >= 2 && nm(full) === name) m.push("名前");
    else if (name.length >= 2 && old && nm(old) === name) m.push("旧氏名");
    if (!m.length) continue;
    const info = [code, status, pos, joined && `入社 ${joined}`, left && `退職 ${left}`].filter(Boolean).join(" / ");
    hits.push({ kind: "VS入社済み", name: full || old, matches: m, info });
  }
  for (const r of d.black) {
    const [last, first, lastKana, firstKana, ph, age, media, status, reason, detail, writer, date] = r;
    const m: string[] = [];
    if (phone.length >= 10 && phoneOf(ph) === phone) m.push("電話");
    if (name.length >= 2 && last && first && nm(last + first) === name) m.push("名前");
    if (kana.length >= 3 && lastKana && firstKana && kata(lastKana + firstKana) === kana) m.push("カナ");
    if (!m.length) continue;
    const info = [date, writer && `記入:${writer}`, media, age && `${age}歳`, status, reason, detail].filter(Boolean).join(" / ");
    hits.push({ kind: "ブラックリスト投入済み", name: `${last}${first}` || `${lastKana}${firstKana}`, matches: m, info });
  }
  return hits.sort((a, b) => b.matches.length - a.matches.length).slice(0, 10);
}
