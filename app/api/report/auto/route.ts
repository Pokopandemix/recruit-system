import { computeReport, saveRun } from "@/lib/report-server";
import { addDays, todayJst } from "@/lib/report";
import { supabase } from "@/lib/supabase";
import { RULE_VERSION } from "@/lib/report";

export const runtime = "nodejs";
export const maxDuration = 60;

// 毎日0:00（日本時間）：前日の日報・月報を作って保存（Vercel Cron）。集計して保存するだけで、データは返さない
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  const ua = req.headers.get("user-agent") ?? "";
  if (secret ? auth !== `Bearer ${secret}` : !/vercel-cron/i.test(ua)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const day = addDays(todayJst(), -1);
  try {
    const { result } = await computeReport(day);
    const r = await saveRun(result, true);
    return Response.json({ day, ...r });
  } catch (e) {
    // 取得エラーも履歴に残す（翌日以降の実行は止めない）
    await supabase.from("report_runs").insert({ target_date: day, status: "取得エラー", auto: true, rule_version: RULE_VERSION, error: (e as Error).message });
    return Response.json({ day, error: (e as Error).message }, { status: 500 });
  }
}
