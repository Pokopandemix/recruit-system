import { computeReport } from "@/lib/report-server";
import { todayJst } from "@/lib/report";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

// ログインしている人か、確認用トークン（Vercelの REPORT_CHECK_TOKEN）を持っている人だけ
async function allowed(req: Request) {
  const t = process.env.REPORT_CHECK_TOKEN;
  if (t && t.length >= 16 && req.headers.get("authorization") === `Bearer ${t}`) return true;
  const jar = cookies();
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { cookies: { getAll: () => jar.getAll(), setAll: () => {} } });
  return !!(await sb.auth.getUser()).data.user;
}

export const runtime = "nodejs";
export const maxDuration = 60;

// 確認用：月報のOB設置・OB結果が「どの人を・何で」数えたか（ブラウザで開いて見る）
export async function GET(req: Request) {
  if (!(await allowed(req))) return Response.json({ error: "ログインしてください" }, { status: 401 });
  const day = new URL(req.url).searchParams.get("date") || todayJst();
  try {
    const { result } = await computeReport(day);
    const m = result.month;
    const show = (xs: { name: string; src: string; note: string }[]) => xs.map((x) => `${x.src}｜${x.name}｜${x.note}`);
    return Response.json({
      日報: result.dailyText,
      月報: result.monthlyText,
      確認事項: result.questions.map((q) => `${q.title}｜${q.name}｜${q.lines.join(" ")}`),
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
