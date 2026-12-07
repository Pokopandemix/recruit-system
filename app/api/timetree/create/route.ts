import { ttLogin, ttCalendarId, ttCreateEvents, type NewEvent } from "@/lib/timetree";

export const runtime = "nodejs";
export const maxDuration = 60;

// 応募者をTimeTreeに予定として登録（グレー・10分）
export async function POST(req: Request) {
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR)
    return Response.json({ error: "TimeTreeの設定（Vercelの環境変数）がありません" }, { status: 500 });
  const { items } = (await req.json()) as { items: NewEvent[] };
  if (!Array.isArray(items) || !items.length || items.length > 30)
    return Response.json({ error: "予定がありません" }, { status: 400 });
  const clean = items.map((i) => ({
    title: String(i.title).slice(0, 100),
    note: String(i.note).slice(0, 3000),
    start: Number(i.start),
    minutes: 10,
  }));
  try {
    const s = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
    const id = await ttCalendarId(s, TIMETREE_CALENDAR);
    return Response.json(await ttCreateEvents(s, id, clean));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
