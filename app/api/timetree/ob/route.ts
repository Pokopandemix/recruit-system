import { ttLogin, ttCalendarId, ttEvents, ttGrayLabel } from "@/lib/timetree";
import { supabase, normName, normKana } from "@/lib/supabase";

export const runtime = "nodejs";
export const maxDuration = 60;

type Raw = { uuid: string; title: string; note?: string | null; start_at: number; end_at?: number; all_day: boolean; label_id?: number };
const ms = (t: number) => (t < 1e12 ? t * 1000 : t);

// OBタブ用：TimeTreeの二次面接（来社）の予定を、アプリの人とつないで返す
// 二次面接＝「🔥/来社/二次/OB/クロ」が件名にある、またはグレー以外で60分以上の予定（電話・スタートは除く）
export async function GET(req: Request) {
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR) return Response.json({ error: "TimeTreeの設定がありません" }, { status: 500 });
  const debug = new URL(req.url).searchParams.has("debug");
  try {
    const s = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
    const cal = await ttCalendarId(s, TIMETREE_CALENDAR);
    const [all, labels] = await Promise.all([ttEvents(s, cal) as Promise<Raw[]>, ttGrayLabel(s, cal).catch(() => ({ gray: null, all: [] }))]);
    const grayId = labels.gray ? Number((labels.gray as { id: unknown }).id) : null;
    const now = Date.now();
    const win = all.filter((e) => !e.all_day && ms(e.start_at) > now - 14 * 864e5 && ms(e.start_at) < now + 45 * 864e5);
    if (debug)
      return Response.json(
        win
          .sort((a, b) => a.start_at - b.start_at)
          .map((e) => ({ t: new Date(ms(e.start_at) + 9 * 3600000).toISOString().slice(5, 16), min: e.end_at ? Math.round((ms(e.end_at) - ms(e.start_at)) / 60000) : null, label: e.label_id, title: e.title }))
      );

    const isOb = (e: Raw) => {
      const t = e.title ?? "";
      if (/スタート|電話/.test(t)) return false;
      if (/🔥|来社|二次|OB|クロ/i.test(t)) return true;
      const min = e.end_at ? (ms(e.end_at) - ms(e.start_at)) / 60000 : 0;
      return min >= 60 && e.label_id !== grayId;
    };
    const evs = win.filter(isOb);

    // 名前で人を探す（3文字以上）
    const { data } = await supabase.from("applicants").select("id,name_kanji,name_kana,age").eq("active", true).limit(5000);
    const index = new Map<string, { id: string; age: string | null }[]>();
    for (const p of data ?? []) {
      for (const k of [normName(p.name_kanji), normKana(p.name_kana)]) {
        if (k.length < 3) continue;
        index.set(k, [...(index.get(k) ?? []), { id: p.id, age: p.age }]);
      }
    }
    const keys = [...index.keys()].sort((a, b) => b.length - a.length);
    const out = evs.map((e) => {
      const text = normKana(`${e.title ?? ""} ${e.note ?? ""}`);
      const key = keys.find((k) => text.includes(k));
      let hit = key ? index.get(key)! : [];
      if (hit.length > 1) {
        const age = /[(（](\d{2})[)）]/.exec(e.title ?? "")?.[1];
        hit = age ? hit.filter((h) => h.age === age) : [];
      }
      return { uuid: e.uuid, title: e.title, start: ms(e.start_at), applicant_id: hit.length === 1 ? hit[0].id : null };
    });
    return Response.json({ events: out });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
