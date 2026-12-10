// 一次面談の結果をTimeTreeに反映：一次面談の予定（グレー）のタイトル冒頭に「落ち：」などを付け、メモをアプリの内容で更新
import { supabase, normKana, normName, toIsoDateTime, type Applicant } from "@/lib/supabase";
import { ttNote } from "@/lib/messages";
import { ttLogin, ttCalendarId, ttEvents, ttGrayLabel, ttObLabels, ttUpdateEvent } from "@/lib/timetree";

export const runtime = "nodejs";
export const maxDuration = 60;

const RESULTS = ["落ち", "保留", "通過", "辞退"] as const;
const ms = (t: number) => (t < 1e12 ? t * 1000 : t);
// 先頭の「落ち：」「(仮)」などを外した元のタイトル
const baseTitle = (t: string) => t.replace(/^\s*(?:(?:落ち|保留|通過|辞退)\s*[：:]\s*)+/, "").replace(/^\s*[(（]仮[)）]\s*/, "");

export async function POST(req: Request) {
  const { id, result, reason } = (await req.json().catch(() => ({}))) as { id?: string; result?: string; reason?: string };
  if (!id) return Response.json({ error: "id がありません" }, { status: 400 });
  const res = RESULTS.find((r) => r === result) ?? null; // null＝結果なし（冒頭を外す）
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR) return Response.json({ error: "TimeTreeの設定がありません" }, { status: 500 });
  const { data: a, error } = await supabase.from("applicants").select("*").eq("id", id).single();
  if (error || !a) return Response.json({ error: error?.message ?? "見つかりません" }, { status: 404 });
  const p = a as Applicant;

  try {
    const s = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
    const cal = await ttCalendarId(s, TIMETREE_CALENDAR);
    const [events, labels] = await Promise.all([ttEvents(s, cal) as unknown as Promise<Record<string, unknown>[]>, ttGrayLabel(s, cal).catch(() => ({ gray: null, all: [] }))]);
    const ob = ttObLabels(labels.all as never);
    // 一次面談の予定：二次（東京・大阪ラベル）以外で、名前（カナ・漢字）が入っているもの
    const kana = normKana(p.name_kana);
    const kanji = normName(p.name_kanji);
    const cands = events.filter((e) => {
      if (e.all_day || e.deactivated_at) return false;
      if (e.label_id === ob.tokyo || e.label_id === ob.osaka) return false;
      const t = normKana(String(e.title ?? ""));
      const tk = normName(String(e.title ?? ""));
      if (!((kana.length >= 3 && t.includes(kana)) || (kanji.length >= 2 && tk.includes(kanji)))) return false;
      const age = /[(（](\d{2})[)）]/.exec(String(e.title ?? "").normalize("NFKC"))?.[1];
      return !age || !p.age || age === String(p.age);
    });
    if (!cands.length) return Response.json({ error: "TimeTreeに一次面談の予定が見つかりませんでした" }, { status: 404 });
    // 一次の日時に一番近い予定（なければ一番新しい予定）
    const firstIso = toIsoDateTime(p.first_at);
    const target = firstIso ? new Date(`${firstIso}:00+09:00`).getTime() : Date.now();
    const ev = cands.sort((x, y) => Math.abs(ms(Number(x.start_at)) - target) - Math.abs(ms(Number(y.start_at)) - target))[0];

    const title = `${res ? `${res}：` : ""}${baseTitle(String(ev.title ?? ""))}`.slice(0, 100);
    const why = (reason ?? p.dropout_reason ?? "").trim();
    const note = [res === "落ち" ? `落ち：${why}` : "", ttNote(p as never, true)].filter(Boolean).join("\n").slice(0, 3000);
    const r = await ttUpdateEvent(s, cal, ev, { title, note });
    if (!r.ok) return Response.json({ error: `TimeTreeの更新に失敗しました（${r.status}）${r.error ?? ""}` }, { status: 502 });
    return Response.json({ ok: true, title });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
