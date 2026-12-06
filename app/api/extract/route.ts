import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";

export const runtime = "nodejs";
export const maxDuration = 120;

const Entry = z.object({
  location: z.string().describe("大阪 or 東京（面接・勤務エリア）。不明なら空"),
  name_kanji: z.string(),
  name_kana: z.string().describe("カタカナ"),
  gender: z.string(),
  age: z.string().describe("数字のみ"),
  phone: z.string().describe("数字のみ"),
  residence: z.string().describe("住まい（都道府県・市区町村など）"),
  source: z.string().describe("応募媒体（Indeed, バイトル, type, Airwork, doda, エン転職 など）"),
  desired_job: z.string().describe("応募した職種"),
  days_per_week: z.string(),
  job: z.string().describe("現在のお仕事・職歴"),
  other_applications: z.string().describe("他社応募の状況"),
  start_available: z.string().describe("スタート可能日"),
  visit_at: z.string().describe("来社日時"),
  memo: z.string().describe("上記以外で採用担当が知っておくべき情報（簡潔に）"),
  apply_date: z.string().describe("応募日（M/D形式）"),
});

const Result = z.object({
  people: z.array(
    Entry.extend({
      images: z.array(z.number().int()).describe("この人の情報が写っている画像の番号（0始まり）"),
    })
  ),
});

type Img = { media_type: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; data: string };

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: "ANTHROPIC_API_KEY が未設定です（Vercelの環境変数）" }, { status: 500 });
  }
  const { images } = (await req.json()) as { images: Img[] };
  if (!images?.length) return Response.json({ error: "画像がありません" }, { status: 400 });

  const client = new Anthropic();
  try {
    const res = await client.messages.parse({
      model: "claude-haiku-5-5",
      max_tokens: 16000,
      output_config: { effort: "low", format: zodOutputFormat(Result) },
      messages: [
        {
          role: "user",
          content: [
            ...images.flatMap((im, i) => [
              { type: "text" as const, text: `画像${i}` },
              {
                type: "image" as const,
                source: { type: "base64" as const, media_type: im.media_type, data: im.data },
              },
            ]),
            {
              type: "text",
              text:
                "求人への応募画面（または一次面談メモ）のスクリーンショットです。写っている求職者ごとに情報を読み取ってください。" +
                "1人の情報が複数の画像に分かれていることがあります（名前が写っていない続きの画像もある）。名前・電話・カナ・年齢・画面のつながりから同じ人と判断できるものは1人にまとめてください。" +
                "1枚に複数人が写っている場合は人ごとに分けてください。画像の順番はばらばらです。" +
                "画像に書かれていない項目は推測せず空文字にしてください。",
            },
          ],
        },
      ],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) {
      return Response.json({ error: "読み取れませんでした" }, { status: 422 });
    }
    return Response.json({ people: res.parsed_output.people });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) {
      return Response.json({ error: "APIキーが正しくありません" }, { status: 500 });
    }
    if (e instanceof Anthropic.RateLimitError) {
      return Response.json({ error: "混み合っています。少し待って再度お試しください" }, { status: 429 });
    }
    if (e instanceof Anthropic.APIError) {
      return Response.json({ error: `読み取りエラー (${e.status})` }, { status: 502 });
    }
    throw e;
  }
}
