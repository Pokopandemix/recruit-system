import { createClient } from "@supabase/supabase-js";
import { ttLogin, ttCalendarId, ttEvents, type TTEvent } from "@/lib/timetree";
import { normName } from "@/lib/supabase";

export const runtime = "nodejs";
export const maxDuration = 60;

type Row = { id: string; name_kanji: string; visit_at: string | null; second_interview_at: string | null };

const WD = ["日", "月", "火", "水", "木", "金", "土"];
function fmt(e: TTEvent) {
  const ms = e.start_at < 1e12 ? e.start_at * 1000 : e.start_at;
  const d = new Date(ms + 9 * 3600 * 1000); // JST
  const s = `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WD[d.getUTCDay()]})`;
  return e.all_day ? s : `${s} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

export async function POST() {
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR) {
    return Response.json({ error: "TIMETREE_EMAIL / TIMETREE_PASSWORD / TIMETREE_CALENDAR が未設定です" }, { status: 500 });
  }
  try {
    const session = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
    const calId = await ttCalendarId(session, TIMETREE_CALENDAR);
    const all = await ttEvents(session, calId);

    // 直近60日〜先90日の予定だけ
    const now = Date.now();
    const events = all.filter((e) => {
      const ms = e.start_at < 1e12 ? e.start_at * 1000 : e.start_at;
      return ms > now - 60 * 864e5 && ms < now + 90 * 864e5;
    });

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    const people: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb
        .from("applicants")
        .select("id,name_kanji,visit_at,second_interview_at")
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      people.push(...((data ?? []) as Row[]));
      if (!data || data.length < 1000) break;
    }
    const byName = new Map<string, Row[]>();
    for (const p of people) {
      const n = normName(p.name_kanji);
      if (n.length < 2) continue;
      byName.set(n, [...(byName.get(n) ?? []), p]);
    }
    const names = [...byName.keys()].sort((a, b) => b.length - a.length);

    const updated: { name: string; field: string; value: string; title: string }[] = [];
    const unmatched: string[] = [];
    const ambiguous: string[] = [];
    for (const e of events) {
      const text = normName(`${e.title ?? ""} ${e.note ?? ""}`);
      const name = names.find((n) => text.includes(n));
      if (!name) {
        unmatched.push(`${fmt(e)} ${e.title}`);
        continue;
      }
      const rows = byName.get(name)!;
      if (rows.length > 1) {
        ambiguous.push(`${fmt(e)} ${e.title}（同名${rows.length}人）`);
        continue;
      }
      const p = rows[0];
      const field = /二次/.test(e.title ?? "") ? "second_interview_at" : "visit_at";
      const value = fmt(e);
      if (p[field] === value) continue;
      const { error } = await sb.from("applicants").update({ [field]: value }).eq("id", p.id);
      if (error) throw new Error(error.message);
      p[field] = value;
      updated.push({ name: p.name_kanji, field: field === "visit_at" ? "来社日時" : "二次面接日時", value, title: e.title });
    }
    return Response.json({ total: events.length, updated, unmatched: unmatched.slice(0, 50), ambiguous });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
