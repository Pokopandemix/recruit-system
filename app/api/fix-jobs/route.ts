// 1回だけ使う修正：職を「SNS」と省略して記録していた「SNS用音楽の編集スタッフ」などを、求人の職種名に直す
// ログインした状態でブラウザから開く（/api/fix-jobs）。アプリの希望職種とスプシの「職」を直す
import { supabase } from "@/lib/supabase";
import { callGas } from "@/lib/gas";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET() {
  const { data, error } = await supabase.from("applicants").select("id,name_kana,phone,job_title,desired_job").ilike("job_title", "%音楽%").limit(2000);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const list = (data ?? []).filter((a) => a.job_title && a.desired_job !== a.job_title.trim());
  let app = 0;
  for (const a of list) {
    const { error: e } = await supabase.from("applicants").update({ desired_job: a.job_title.trim() }).eq("id", a.id);
    if (!e) app++;
  }
  // スプシ：音楽の求人に応募した人（アプリにいる人全員）の行で、職が「SNS」のものを直す
  const items = (data ?? []).filter((a) => a.job_title).map((a) => ({ phone: a.phone, kana: a.name_kana, job: a.job_title.trim() }));
  const { json } = items.length ? await callGas({ action: "setjob", items }) : { json: { updated: [] } };
  return Response.json({ アプリで直した人数: app, 音楽の求人の人数: items.length, スプシ: json });
}
