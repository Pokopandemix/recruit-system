import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { normKana, normPhone } from "@/lib/supabase";

export const runtime = "nodejs";
export const maxDuration = 120;

const Entry = z.object({
  company: z.string().describe("応募先の会社名（Antrace / universe など）。書かれていなければ空"),
  location: z
    .string()
    .describe("「大阪」か「東京」のどちらか。勤務・面接エリアが書かれていればそれ、なければ住所から東京と大阪のどちらが近いかで判断して必ずどちらかにする"),
  name_kanji: z.string().describe("漢字の氏名。漢字表記がなければ空"),
  name_kana: z.string().describe("氏名の読み（カタカナ・スペースなし）"),
  gender: z.string().describe("「男」か「女」。書かれていなければ名前から予測して必ずどちらかにする"),
  age: z.string().describe("年齢・数字のみ（書かれていれば）"),
  birth_date: z.string().describe("生年月日を西暦の YYYY-MM-DD で（平成・昭和などは西暦に直す）。書かれていなければ空"),
  phone: z
    .string()
    .describe(
      "数字のみ。+81 などの国番号は外して0から始まる国内の番号に（例: +81 90-1234-5678 → 09012345678）。" +
        "1桁ずつ画像と見比べて書き写す。携帯（070/080/090）は11桁。6と8、1と7、3と8、0と9 の見間違いに注意"
    ),
  email: z.string(),
  address: z.string().describe("住所。書かれている情報をできるだけ詳しく（郵便番号・都道府県・市区町村・番地・建物名まで、わかる範囲すべて）"),
  source: z
    .string()
    .describe(
      "応募媒体（Indeed, バイトル, type, Airワーク, doda, エン転職, Wantedly, 女の転職, スポジョバ など）。" +
        "媒体名が文字で書かれていなくても、画面のロゴ・URL・レイアウト・メール文面（例: indeed.com、Indeed Apply、employers.indeed）から判断する"
    ),
  job_title: z.string().describe("応募した求人の職種名。求職者が見てわかる名前そのまま（例: 動画クリエイター、SNSマーケター、Webデザイナー）"),
  job: z
    .string()
    .describe("職歴を古い順に「→」でつなぐ。会社名・日付は書かず、仕事内容と期間だけ（例: カフェのバイト1年→事務PC業務2年→営業事務3ヶ月）"),
  current_status: z.string().describe("現在の状況（例: 営業事務、無職、大学3年）。学生なら何年生か"),
  visit_at: z.string().describe("来社日時（書かれていれば）"),
  apply_date: z.string().describe("応募日（M/D形式）"),
});

const Result = z.object({
  people: z.array(
    Entry.extend({
      images: z.array(z.number().int()).describe("この人の情報が写っている画像の番号（0始まり）"),
    })
  ),
});

// "YYYY-MM-DD" → 日本時間の今日時点の満年齢
function ageFrom(birth: string): number | null {
  const m = /^(\d{4})\D(\d{1,2})\D(\d{1,2})/.exec(birth.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const now = new Date(Date.now() + 9 * 3600000);
  const [ty, tm, td] = [now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate()];
  let age = ty - y;
  if (tm < mo || (tm === mo && td < d)) age--;
  return age >= 10 && age <= 100 ? age : null;
}

type Img = { media_type: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; data: string; label?: string };

// 電話番号だけをもう一度、別に読む（2回の読み取りが合わなければ確認をお願いする）
const Phones = z.object({
  people: z.array(
    z.object({
      name: z.string().describe("氏名（漢字またはカナ、画像のまま）"),
      phone_digits: z.string().describe("電話番号を画像から1桁ずつ書き写し、数字だけを並べる（ハイフン・空白なし）。+81は0に直す"),
    })
  ),
});
const key = (s: string) => normKana(s).replace(/\s/g, "");
const validPhone = (p: string) => (/^0[789]0/.test(p) ? p.length === 11 : /^0\d{9,10}$/.test(p));

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: "ANTHROPIC_API_KEY が未設定です（Vercelの環境変数）" }, { status: 500 });
  }
  const { images, hint } = (await req.json()) as { images: Img[]; hint?: string };
  const note = String(hint ?? "").trim().slice(0, 300);
  if (!images?.length) return Response.json({ error: "画像がありません" }, { status: 400 });

  const client = new Anthropic();
  const imageBlocks = images.flatMap((im, i) => [
    { type: "text" as const, text: `画像${i}${im.label ? `（${im.label}）` : ""}` },
    { type: "image" as const, source: { type: "base64" as const, media_type: im.media_type, data: im.data } },
  ]);
  try {
    // 電話番号の確認用の読み取り（本体と同時に走らせる）
    const phoneCheck = client.messages
      .parse({
        model: "claude-sonnet-5-5",
        max_tokens: 4000,
        output_config: { effort: "low", format: zodOutputFormat(Phones) },
        messages: [
          {
            role: "user",
            content: [
              ...imageBlocks,
              {
                type: "text",
                text: "求職者の応募画面のスクリーンショットです。写っている人ごとに、氏名と電話番号だけを書き写してください。電話番号は1桁ずつ画像と見比べて正確に。推測はしないでください。",
              },
            ],
          },
        ],
      })
      .then((r) => r.parsed_output?.people ?? [])
      .catch(() => null);
    const res = await client.messages.parse({
      model: "claude-sonnet-5-5",
      max_tokens: 16000,
      output_config: { effort: "low", format: zodOutputFormat(Result) },
      messages: [
        {
          role: "user",
          content: [
            ...imageBlocks,
            {
              type: "text",
              text:
                "求人への応募画面（または一次面談メモ）のスクリーンショットです。写っている求職者ごとに情報を読み取ってください。" +
                "縦長の画面は上から順に分割して送っています（ラベルに「写真N の M/K」とあるものは同じ写真の続き。つなぎ目は少し重なっています）。" +
                "1人の情報が複数の画像に分かれていることがあります（名前が写っていない続きの画像もある）。名前・電話・カナ・年齢・画面のつながりから同じ人と判断できるものは1人にまとめてください。" +
                "1枚に複数人が写っている場合は人ごとに分けてください。画像の順番はばらばらです。" +
                "画像に書かれていない項目は推測せず空文字にしてください（性別だけは例外で、書かれていなければ名前から予測する）。" +
                (note ? `\n\n採用担当者からの指示（画像より優先して全員に当てはめる）：${note}` : ""),
            },
          ],
        },
      ],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) {
      return Response.json({ error: "読み取れませんでした" }, { status: 422 });
    }
    // 生年月日があれば今日時点の年齢を計算して入れる
    const checks = await phoneCheck;
    const people = res.parsed_output.people.map(({ birth_date, ...p }) => {
      const age = ageFrom(birth_date);
      const phone = normPhone(p.phone);
      // 2回目の読み取りと照合。合わない・桁数がおかしいときは確認をお願いする
      let phone_warn = "";
      if (phone) {
        const names = [key(p.name_kanji), key(p.name_kana)].filter(Boolean);
        const other = checks?.find((c) => names.includes(key(c.name)) || names.some((n) => n && key(c.name).includes(n)));
        const second = other ? normPhone(other.phone_digits) : "";
        if (!validPhone(phone)) phone_warn = `電話番号の桁数がおかしいです（${phone}）。画像で確認してください`;
        else if (second && second !== phone) phone_warn = `電話番号の読み取りが2回で違いました（${phone} / ${second}）。画像で確認してください`;
      }
      const q = { ...p, name_kana: normKana(p.name_kana), phone, phone_warn }; // ひらがな→カタカナ・スペースなし
      return age === null ? q : { ...q, age: String(age) };
    });
    return Response.json({ people });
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
