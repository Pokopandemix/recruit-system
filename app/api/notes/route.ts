import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { normKana, normPhone, MAIN_FIELDS, H2_FIELDS, H3_FIELDS, type FieldSpec } from "@/lib/supabase";

export const runtime = "nodejs";
export const maxDuration = 60;

// 面談メモなどの文面 → 応募者の項目（①一次面談・②二次面接・③合格連絡）
const SECTIONS: [string, FieldSpec[]][] = [
  ["①一次面談ヒアリング", MAIN_FIELDS],
  ["②二次面接ヒアリング", H2_FIELDS],
  ["③合格連絡ヒアリング", H3_FIELDS],
];
const KEYS = [...new Set(SECTIONS.flatMap(([, fs]) => fs.map((f) => f.key)))] as [string, ...string[]];
const STEP_KEYS = ["pass_first", "visited", "hired", "pass_notified", "orientation_done", "ceo_done"] as const;

const Result = z.object({
  name_kanji: z.string().describe("文面に出てくる求職者の漢字氏名（なければ空）"),
  name_kana: z.string().describe("求職者のカタカナ氏名（なければ空）"),
  phone: z.string().describe("求職者の電話番号・数字のみ（なければ空）"),
  age: z.string().describe("年齢・数字のみ（なければ空）"),
  updates: z
    .array(z.object({ key: z.enum(KEYS), value: z.string() }))
    .describe("文面に書かれている内容を入れる項目と値。書かれていない項目は含めない"),
  steps: z.array(z.enum(STEP_KEYS)).describe("文面からはっきり完了したとわかる進捗だけ"),
});

const fieldList = SECTIONS.map(
  ([title, fs]) =>
    `${title}\n` +
    fs
      .map((f) => {
        const kind =
          f.kind === "select" ? `選択肢: ${f.options?.join(" / ")}` : f.kind === "date" ? "日付 M/D" : f.kind === "datetime" ? "日時 M/D HH:MM" : "自由記述";
        return `- ${f.key}: ${f.label}（${kind}）`;
      })
      .join("\n")
).join("\n\n");

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: "ANTHROPIC_API_KEY が未設定です（Vercelの環境変数）" }, { status: 500 });
  }
  const { text } = (await req.json()) as { text?: string };
  const body = String(text ?? "").trim().slice(0, 8000);
  if (!body) return Response.json({ error: "文面がありません" }, { status: 400 });

  const now = new Date(Date.now() + 9 * 3600 * 1000);
  const today = `${now.getUTCFullYear()}/${now.getUTCMonth() + 1}/${now.getUTCDate()}`;
  const client = new Anthropic();
  try {
    const res = await client.messages.parse({
      model: "claude-haiku-5-5",
      max_tokens: 4000,
      output_config: { effort: "low", format: zodOutputFormat(Result) },
      messages: [
        {
          role: "user",
          content:
            `採用担当者が書いた面談メモ（一次面談・二次面接・合格連絡のどれか）です。今日は${today}です。\n` +
            "書かれている内容を、下の項目に振り分けてください。\n" +
            "- 選択式の項目は、選択肢のどれかの表記そのままで入れる。当てはまらなければ入れない\n" +
            "- 日付は M/D、日時は M/D HH:MM（「明日」「来週月曜」などは今日から計算）\n" +
            "- 書かれていない項目は推測しない。名前・年齢・電話は本人の情報だけ（担当者名は入れない）\n" +
            "- どの項目にも当てはまらない補足は、メモの段階に合った「その他」（memo / h2_note / pass_note）にまとめる\n" +
            "- 「結果：クローズ」など二次面接のテンプレートなら②の項目に入れる。合格連絡で聞いたスタート日・オリテ日などは③に入れる\n" +
            "- steps：pass_first=一次面談を通過、visited=二次面接（来社）を実施、hired=二次の結果がクローズ（採用）、pass_notified=合格連絡済み、orientation_done=オリテ実施済み、ceo_done=社長面談実施済み。はっきり書かれているものだけ\n\n" +
            `【項目】\n${fieldList}\n\n【メモ】\n${body}`,
        },
      ],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) {
      return Response.json({ error: "読み取れませんでした" }, { status: 422 });
    }
    const out = res.parsed_output as { name_kana?: string; phone?: string };
    if (out.name_kana) out.name_kana = normKana(out.name_kana); // ひらがな→カタカナ・スペースなし
    if (out.phone) out.phone = normPhone(out.phone); // +81 → 0始まり
    return Response.json(out);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return Response.json({ error: "APIキーが正しくありません" }, { status: 500 });
    if (e instanceof Anthropic.RateLimitError) return Response.json({ error: "混み合っています。少し待って再度お試しください" }, { status: 429 });
    if (e instanceof Anthropic.APIError) return Response.json({ error: `読み取りエラー (${e.status})` }, { status: 502 });
    throw e;
  }
}
