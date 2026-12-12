import { computeReport, saveRun } from "@/lib/report-server";
import { todayJst } from "@/lib/report";

export const runtime = "nodejs";
export const maxDuration = 60;

// 指定日の日報・月報（毎回最新のデータで集計）と、その日の作成履歴
export async function GET(req: Request) {
  const day = new URL(req.url).searchParams.get("date") || todayJst();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return Response.json({ error: "日付の形が正しくありません" }, { status: 400 });
  try {
    const loaded = await computeReport(day);
    // 確認事項がなければ完成版を履歴に保存（同じ内容なら保存しない）。失敗しても表示は返す
    if (!loaded.result.questions.length) await saveRun(loaded.result, false).catch(() => null);
    return Response.json({ ...loaded, runs: [] });
  } catch (e) {
    return Response.json({ error: `データを取得できませんでした：${(e as Error).message}` }, { status: 502 });
  }
}
