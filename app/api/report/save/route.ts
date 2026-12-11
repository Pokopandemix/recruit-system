import { computeReport, saveRun } from "@/lib/report-server";

export const runtime = "nodejs";
export const maxDuration = 60;

// 今のデータで集計し直して、履歴に保存（同じ内容なら保存しない）
export async function POST(req: Request) {
  const { date } = (await req.json()) as { date?: string };
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: "日付がありません" }, { status: 400 });
  try {
    const { result } = await computeReport(date);
    return Response.json(await saveRun(result, false));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
