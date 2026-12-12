// 日報の一次落ち理由を、AIで正しい日本語・やわらかい表現に整える（サーバー側だけ）
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { supabase } from "@/lib/supabase";

const Out = z.object({ items: z.array(z.object({ raw: z.string(), text: z.string() })) });

// 一度整えた文はSupabase（report_settings の key="polish"）に覚えておき、同じ文はAIに送らない
export async function polishReasons(reasons: string[]): Promise<Record<string, string>> {
  const { data } = await supabase.from("report_settings").select("value").eq("key", "polish").maybeSingle();
  const memo = ((data?.value as Record<string, string>) ?? {}) as Record<string, string>;
  const todo = [...new Set(reasons.map((r) => r.trim()).filter((r) => r && !memo[r]))];
  if (!todo.length || !process.env.ANTHROPIC_API_KEY) return memo;

  const client = new Anthropic();
  const res = await client.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 4000,
    output_config: { effort: "low", format: zodOutputFormat(Out) },
    messages: [
      {
        role: "user",
        content:
          "採用の日報に載せる「一次面談で見送った理由」のメモです。社内向けの日報にそのまま載せられるよう、1件ずつ整えてください。\n" +
          "- 誤字・脱字・文法を直し、自然で正しい日本語にする\n" +
          "- きつい言い方・相手を否定する言葉は、事実を変えずにやわらかい表現にする（例「態度が悪い」→「対応面に懸念あり」）\n" +
          "- 書かれていない内容は足さない。意味は変えない\n" +
          "- 短く、体言止め中心の報告文で（例「入室なし・メッセージへの返信なし。対応面も踏まえ見送り。」）\n" +
          "- raw には元の文をそのまま入れる\n\n" +
          todo.map((t, i) => `${i + 1}. ${t}`).join("\n"),
      },
    ],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) return memo;
  for (const it of res.parsed_output.items) if (todo.includes(it.raw.trim()) && it.text.trim()) memo[it.raw.trim()] = it.text.trim();
  await supabase.from("report_settings").upsert({ key: "polish", value: memo });
  return memo;
}
