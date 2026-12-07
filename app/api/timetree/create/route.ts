import { ttLogin, ttCalendarId, ttCreateEvents, ttDeleteEvent, type NewEvent } from "@/lib/timetree";

export const runtime = "nodejs";
export const maxDuration = 120;

// 応募者をTimeTreeに予定として登録（既定はグレー・10分。二次面接は色・時間指定）
const COLORS = ["gray", "purple", "yellow"] as const;
export async function POST(req: Request) {
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR)
    return Response.json({ error: "TimeTreeの設定（Vercelの環境変数）がありません" }, { status: 500 });
  const { items, remove } = (await req.json()) as { items: NewEvent[]; remove?: string[] };
  if (!Array.isArray(items) || items.length > 30 || (!items.length && !remove?.length))
    return Response.json({ error: "予定がありません" }, { status: 400 });
  const clean = items.map((i) => ({
    title: String(i.title).slice(0, 100),
    note: String(i.note).slice(0, 3000),
    start: Number(i.start),
    minutes: Math.min(240, Math.max(10, Number(i.minutes) || 10)),
    color: COLORS.find((c) => c === i.color) ?? "gray",
  }));
  try {
    const s = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
    const id = await ttCalendarId(s, TIMETREE_CALENDAR);
    const removed = [];
    for (const u of (remove ?? []).filter((u) => /^[\w-]{1,64}$/.test(u)).slice(0, 5))
      removed.push(await ttDeleteEvent(s, id, u).catch(() => false));
    if (!clean.length) return Response.json({ removed, results: [] });
    return Response.json({ ...(await ttCreateEvents(s, id, clean)), removed });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
