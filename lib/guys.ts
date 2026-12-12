// ガイズマスタ（VS入社済み）・ブラックリストに載っている人かを調べる
// 元のスプシは閲覧のみなので、AntraceがIMPORTRANGEで取り込んだ中継スプシをGAS経由で読む
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { callGas } from "@/lib/gas";
import { supabase } from "@/lib/supabase";

export type GuysData = {
  master: string[][]; // [姓名, 旧氏名, ステータス, ポジション, 入社日, 退職日, ガイズコード, オフィス名, 稼働中案件]
  black: string[][]; // [苗字, 名前, 苗字カナ, 名前カナ, 電話, 年齢, 媒体, ステータス, 理由, 詳細, 記入者, 日付]
};
export type GuysHit = {
  kind: "VS入社済み" | "ブラックリスト投入済み";
  name: string;
  matches: string[];
  info: string;
  memo: string; // 応募管理のメモ欄に書く要約（ブラックリストの理由は finishMemos でAIがまとめる）
  reason?: string; // ブラックリストの理由（元の文）
};

const ym = (s?: string) => {
  const m = /^(\d{4})\/(\d{1,2})/.exec(s ?? "");
  return m ? `${m[1].slice(2)}/${m[2].padStart(2, "0")}` : "";
};
const co = (s?: string) => String(s ?? "").replace(/株式会社|（株）|\(株\)/g, "").trim();
const stay = (from?: string, to?: string) => {
  const a = Date.parse(String(from ?? "").replace(/\//g, "-")), b = Date.parse(String(to ?? "").replace(/\//g, "-"));
  if (!a || !b || b < a) return "";
  const d = Math.round((b - a) / 86400000) + 1;
  if (d < 60) return `${d}日`;
  const mo = Math.round(d / 30.4);
  return mo < 24 ? `約${mo}ヶ月` : `約${Math.floor(mo / 12)}年${mo % 12 ? `${mo % 12}ヶ月` : ""}`;
};
const NAME_ONLY = "（同姓同名の可能性あり）";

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
    const office = co(r[7]), project = String(r[8] ?? "").trim();
    const info = [code, status, pos, office, joined && `入社 ${joined}`, left && `退職 ${left}`].filter(Boolean).join(" / ");
    const inNow = /所属中/.test(status);
    const st = inNow ? `在籍中${/オーナー/.test(status) ? "（オーナー）" : ""}` : status || "退職";
    const when = [ym(joined) && `${[ym(joined), office].filter(Boolean).join(" ")}入社`, !inNow && left && `${ym(left)}退職${stay(joined, left) ? `（${stay(joined, left)}）` : ""}`]
      .filter(Boolean)
      .join("→");
    const memo = [`【過去V】${st}`, [when, pos && !st.includes(pos) && `（${pos}）`].filter(Boolean).join(""), project && `${project}${inNow ? "稼働中" : ""}`]
      .filter(Boolean)
      .join("｜") + (m.length === 1 ? NAME_ONLY : "");
    hits.push({ kind: "VS入社済み", name: full || old, matches: m, info, memo });
  }
  for (const r of d.black) {
    const [last, first, lastKana, firstKana, ph, age, media, status, reason, detail, writer, date] = r;
    const m: string[] = [];
    if (phone.length >= 10 && phoneOf(ph) === phone) m.push("電話");
    if (name.length >= 2 && last && first && nm(last + first) === name) m.push("名前");
    if (kana.length >= 3 && lastKana && firstKana && kata(lastKana + firstKana) === kana) m.push("カナ");
    if (!m.length) continue;
    const info = [date, writer && `記入:${writer}`, media, age && `${age}歳`, status, reason, detail].filter(Boolean).join(" / ");
    const reasonRaw = [status, reason, detail].filter(Boolean).join("／");
    const head = `【BL】${[ym(date), co(writer) && `${co(writer)}登録`].filter(Boolean).join(" ")}`;
    const nameOnly = m.length === 1 && m[0] === "名前" ? NAME_ONLY : "";
    hits.push({ kind: "ブラックリスト投入済み", name: `${last}${first}` || `${lastKana}${firstKana}`, matches: m, info, memo: `${head}｜${reasonRaw}${nameOnly}`, reason: reasonRaw });
  }
  return hits.sort((a, b) => b.matches.length - a.matches.length).slice(0, 10);
}

// ブラックリストの理由（区分／理由／詳細）をAIで80〜100字にまとめてメモにする。まとめた文は覚えておく
const Sum = z.object({ items: z.array(z.object({ raw: z.string(), text: z.string() })) });
export async function finishMemos(hits: GuysHit[]): Promise<GuysHit[]> {
  const raws = [...new Set(hits.map((h) => h.reason?.trim()).filter((r): r is string => !!r))];
  if (!raws.length) return hits;
  const { data } = await supabase.from("report_settings").select("value").eq("key", "bl_reason").maybeSingle();
  const memo = ((data?.value as Record<string, string>) ?? {}) as Record<string, string>;
  const todo = raws.filter((r) => !memo[r]);
  if (todo.length && process.env.ANTHROPIC_API_KEY) {
    try {
      const res = await new Anthropic().messages.parse({
        model: "claude-opus-5-5",
        max_tokens: 3000,
        output_config: { effort: "low", format: zodOutputFormat(Sum) },
        messages: [
          {
            role: "user",
            content:
              "採用のブラックリストに書かれた理由です（区分／理由／詳細を「／」でつないだもの）。応募管理のメモ欄に載せる1文に、1件ずつまとめてください。\n" +
              "- 80〜100字程度。区分（求人クレームリスク・求人バッティングなど）が含まれる場合は先頭に「区分：」と付ける（区分が「その他」なら付けない）\n" +
              "- 重なっている内容は1つにまとめ、経緯（何をして、どうなったか）と危険度がわかる事実は残す\n" +
              "- 強い言い方は事実を変えずにやわらかくする。書かれていないことは足さない\n" +
              "- 体言止め中心の報告文。raw には元の文をそのまま入れる\n\n" +
              todo.map((t, i) => `${i + 1}. ${t}`).join("\n"),
          },
        ],
      });
      for (const it of res.parsed_output?.items ?? []) if (todo.includes(it.raw.trim()) && it.text.trim()) memo[it.raw.trim()] = it.text.trim();
      await supabase.from("report_settings").upsert({ key: "bl_reason", value: memo });
    } catch {
      // まとめられなければ元の文のまま
    }
  }
  return hits.map((h) => {
    const r = h.reason?.trim();
    if (!r || !memo[r]) return h;
    return { ...h, memo: h.memo.replace(r, memo[r]) };
  });
}
