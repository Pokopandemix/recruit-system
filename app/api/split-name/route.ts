// 氏名を「苗字」と「名前」に分ける（漢字・フリガナ）。スペースがあればそれで分け、なければAIで分ける
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";

export const runtime = "nodejs";

const Out = z.object({ last: z.string(), first: z.string(), lastKana: z.string(), firstKana: z.string() });
const bySpace = (s: string) => {
  const p = s.trim().split(/[\s　]+/).filter(Boolean);
  return p.length >= 2 ? [p[0], p.slice(1).join("")] : null;
};

export async function POST(req: Request) {
  const { kanji = "", kana = "" } = (await req.json().catch(() => ({}))) as { kanji?: string; kana?: string };
  const k = bySpace(kanji), f = bySpace(kana);
  if (k && (f || !kana.trim())) return Response.json({ last: k[0], first: k[1], lastKana: f?.[0] ?? "", firstKana: f?.[1] ?? "" });
  if (!process.env.ANTHROPIC_API_KEY || (!kanji.trim() && !kana.trim())) return Response.json({ error: "分けられませんでした" }, { status: 400 });
  try {
    const res = await new Anthropic().messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 300,
      output_config: { effort: "low", format: zodOutputFormat(Out) },
      messages: [
        {
          role: "user",
          content:
            "日本人（または外国人）の氏名を、苗字と名前に分けてください。漢字とフリガナ（カタカナ）の両方。\n" +
            "- 文字は足したり変えたりしない（フリガナはカタカナで、元の読みのまま）\n" +
            "- フリガナがなければ、漢字の一般的な読みをカタカナで入れる\n" +
            `漢字：${kanji || "（なし）"}\nフリガナ：${kana || "（なし）"}`,
        },
      ],
    });
    if (!res.parsed_output) return Response.json({ error: "分けられませんでした" }, { status: 502 });
    const o = res.parsed_output;
    // スペースで分かれていたほうはそれを使う
    return Response.json({ last: k?.[0] ?? o.last, first: k?.[1] ?? o.first, lastKana: f?.[0] ?? o.lastKana, firstKana: f?.[1] ?? o.firstKana });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
