import { computeReport } from "@/lib/report-server";
import { todayJst } from "@/lib/report";

export const runtime = "nodejs";
export const maxDuration = 60;

// 確認用：月報のOB設置・OB結果が「どの人を・何で」数えたか（ブラウザで開いて見る）
export async function GET(req: Request) {
  const day = new URL(req.url).searchParams.get("date") || todayJst();
  try {
    const { result } = await computeReport(day);
    const m = result.month;
    const show = (xs: { name: string; src: string; note: string }[]) => xs.map((x) => `${x.src}｜${x.name}｜${x.note}`);
    return Response.json({
      注意: result.notes,
      一次: Object.fromEntries(Object.entries(m.first).map(([k, v]) => [k, show(v)])),
      当月の一次通過者のOB: result.trace,
      OB設置: show(m.apply.OB設置),
      OB結果: Object.fromEntries(Object.entries(m.ob).map(([k, v]) => [k, show(v)])),
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
