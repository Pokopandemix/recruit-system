// 1回だけ使う修正：合格者スプシの「業種」(G列)を、アプリに表示している職種に合わせる（違う・空欄を直す）
// ログインした状態でブラウザから開く（/api/fix-passer-jobs）
import { supabase } from "@/lib/supabase";
import { callGas } from "@/lib/gas";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET() {
  const items: { kanji: string; kana: string | null; job: string; apply: string | null }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("applicants")
      .select("name_kanji,name_kana,job_title,desired_job,apply_date")
      .or("job_title.not.is.null,desired_job.not.is.null")
      .range(from, from + 999);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    for (const a of data ?? []) {
      const job = (a.job_title || a.desired_job || "").trim();
      if (job) items.push({ kanji: a.name_kanji, kana: a.name_kana, job, apply: a.apply_date });
    }
    if ((data ?? []).length < 1000) break;
  }
  const { json } = await callGas({ action: "passerJobs", items });
  return Response.json({ アプリの人数: items.length, スプシ: json });
}
