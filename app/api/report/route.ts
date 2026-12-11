import { computeReport } from "@/lib/report-server";
import { supabase } from "@/lib/supabase";
import { todayJst } from "@/lib/report";

export const runtime = "nodejs";
export const maxDuration = 60;

// 指定日の日報・月報（毎回最新のデータで集計）と、その日の作成履歴
export async function GET(req: Request) {
  const day = new URL(req.url).searchParams.get("date") || todayJst();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return Response.json({ error: "日付の形が正しくありません" }, { status: 400 });
  try {
    const loaded = await computeReport(day);
    const { data: runs } = await supabase
      .from("report_runs")
      .select("id,created_at,status,pending,daily,monthly,auto,rule_version,error")
      .eq("target_date", day)
      .order("created_at", { ascending: false })
      .limit(20);
    return Response.json({ ...loaded, runs: runs ?? [] });
  } catch (e) {
    return Response.json({ error: `データを取得できませんでした：${(e as Error).message}` }, { status: 502 });
  }
}
