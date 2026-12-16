import { ttLogin, ttCalendarId, ttEvents, ttRoleLabels } from "@/lib/timetree";

export const runtime = "nodejs";
export const maxDuration = 60;

// 一次通過SMS用：次の土日の、二次面接（東京＝黄・大阪＝紫）が入っていない2時間枠（9〜21時）
const JST = 9 * 3600e3;
const ms = (t: number) => (t < 1e12 ? t * 1000 : t);
const HOURS = [9, 11, 13, 15, 17, 19];

export async function GET(req: Request) {
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR) return Response.json({ error: "TimeTreeの設定がありません" }, { status: 500 });
  const loc = new URL(req.url).searchParams.get("loc") === "大阪" ? "大阪" : "東京";
  // 次の土曜日・日曜日（今日より後でいちばん近い日。今日が土曜なら明日の日曜と来週の土曜）
  const now = new Date(Date.now() + JST);
  const days = [6, 0].map((wd) => {
    const add = ((wd - now.getUTCDay() + 7) % 7) || 7;
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add));
  });
  const starts = days.flatMap((d) => HOURS.map((h) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h) - JST)).sort((a, b) => a - b);
  try {
    const s = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
    const cal = await ttCalendarId(s, TIMETREE_CALENDAR);
    const [all, roles] = await Promise.all([ttEvents(s, cal), ttRoleLabels(s, cal)]);
    const label = loc === "大阪" ? roles.osaka : roles.tokyo;
    if (label == null) return Response.json({ error: `${loc}の二次面接のラベルが見つかりません` }, { status: 502 });
    const busy = all
      .filter((e) => !e.all_day && Number(e.label_id) === label && !/キャンセル|スタート/.test(e.title ?? ""))
      .map((e) => {
        const st = ms(e.start_at);
        const en = (e as { end_at?: number }).end_at ? ms((e as { end_at?: number }).end_at!) : st + 2 * 3600e3;
        return [st, en] as const;
      });
    const slots = starts.filter((t) => !busy.some(([st, en]) => st < t + 2 * 3600e3 && en > t));
    return Response.json({ days: days.map((d) => d.toISOString().slice(0, 10)), loc, slots });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
