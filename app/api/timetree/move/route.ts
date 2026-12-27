import { currentUser } from "@/lib/admin";
import { normName } from "@/lib/staff";
// リスケ：一次面談・二次面接のTimeTreeの予定を新しい日時にずらし、アプリの日時も変える
import { supabase, fromIsoDateTime, type Applicant } from "@/lib/supabase";
import { ttFindEvent, evMs } from "@/lib/tt-find";
import { ttLogin, ttCalendarId, ttUpdateEvent } from "@/lib/timetree";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const { id, kind, at } = (await req.json().catch(() => ({}))) as { id?: string; kind?: string; at?: string };
  if (!id || (kind !== "first" && kind !== "second") || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at ?? ""))
    return Response.json({ error: "日時の形が正しくありません" }, { status: 400 });
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR) return Response.json({ error: "TimeTreeの設定がありません" }, { status: 500 });
  const { data, error } = await supabase.from("applicants").select("*").eq("id", id).single();
  // リーダーは OB者 が自分の人だけ
  const me = await currentUser();
  if (me?.app_metadata?.role === "leader" && !((me.app_metadata.staff_names as string[]) ?? []).includes(normName(data?.ob_person)))
    return Response.json({ error: "この人はOB者が自分ではないので変更できません" }, { status: 403 });
  if (error || !data) return Response.json({ error: error?.message ?? "見つかりません" }, { status: 404 });
  const p = data as Applicant;
  const label = fromIsoDateTime(at!); // アプリの表記「12/12(土) 14:00」
  const start = new Date(`${at}:00+09:00`).getTime();

  try {
    const s = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
    const cal = await ttCalendarId(s, TIMETREE_CALENDAR);
    const ev = await ttFindEvent(s, cal, p, kind);
    let tt = "TimeTreeに予定が見つかりませんでした（アプリの日時だけ変えました）";
    let uuid = "";
    if (ev) {
      const sec = Number(ev.start_at) < 1e12; // 秒で来ていたら秒で返す
      const len = ev.end_at ? evMs(ev.end_at) - evMs(ev.start_at) : (kind === "first" ? 10 : 120) * 60000;
      const r = await ttUpdateEvent(s, cal, ev, { start_at: sec ? start / 1000 : start, end_at: sec ? (start + len) / 1000 : start + len });
      if (!r.ok) return Response.json({ error: `TimeTreeの予定を動かせませんでした（${r.status}）${r.error ?? ""}` }, { status: 502 });
      uuid = String(ev.uuid ?? ev.id ?? "");
      tt = `TimeTreeの予定を ${label} に動かしました`;
    }
    const patch: Partial<Applicant> =
      kind === "first" ? { first_at: label } : { second_interview_at: label, ...(uuid ? { tt_second: `${uuid}|${label}` } : {}) };
    const { error: e2 } = await supabase.from("applicants").update(patch).eq("id", id);
    if (e2) return Response.json({ error: e2.message }, { status: 500 });
    return Response.json({ ok: true, message: tt, patch });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
