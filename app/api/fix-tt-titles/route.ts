// 1回だけ使う修正：今日以降の二次面接（TimeTreeの東京・大阪ラベル）のタイトルを新しい形に直す
// 「(仮)」を外し、年齢の()の後に性別（男/女）を付ける。ログインした状態でブラウザから開く
// /api/fix-tt-titles?dry=1 で確認だけ（変更しない）
import { supabase } from "@/lib/supabase";
import { compute } from "@/lib/ob-events";
import { ttLogin, ttCalendarId, ttEvents, ttUpdateTitle } from "@/lib/timetree";

export const runtime = "nodejs";
export const maxDuration = 300;

const sexOf = (g?: string | null) => (/女/.test(g ?? "") ? "女" : /男/.test(g ?? "") ? "男" : "");
function newTitle(title: string, sex: string): string {
  let t = title.replace(/^\s*[(（]仮[)）]\s*/, "");
  if (sex) t = t.replace(/([(（][0-9０-９]{2}[)）])(?![男女])/, `$1${sex}`);
  return t;
}

export async function GET(req: Request) {
  const dry = new URL(req.url).searchParams.has("dry");
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR) return Response.json({ error: "TimeTreeの設定がありません" }, { status: 500 });
  // 二次面接の予定（アプリの人とつないだもの）
  const ob = (await (await compute(new Request("https://x/api/timetree/ob"))).json()) as { events?: { uuid: string; start: number; applicant_id: string | null }[]; error?: string };
  if (!ob.events) return Response.json({ error: ob.error ?? "TimeTreeを読めませんでした" }, { status: 502 });
  const today = new Date(new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10) + "T00:00:00+09:00").getTime();
  const future = ob.events.filter((e) => e.start >= today);
  const ids = [...new Set(future.map((e) => e.applicant_id).filter(Boolean))] as string[];
  const { data } = ids.length ? await supabase.from("applicants").select("id,gender").in("id", ids) : { data: [] };
  const sex = new Map((data ?? []).map((a) => [a.id as string, sexOf(a.gender as string)]));

  const s = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
  const cal = await ttCalendarId(s, TIMETREE_CALENDAR);
  const raw = new Map(((await ttEvents(s, cal)) as unknown as Record<string, unknown>[]).map((e) => [String(e.uuid ?? e.id), e]));
  const out: { before: string; after: string; ok?: boolean; error?: string; note?: string }[] = [];
  for (const e of future) {
    const r = raw.get(e.uuid);
    if (!r) continue;
    const before = String(r.title ?? "");
    const g = e.applicant_id ? sex.get(e.applicant_id) ?? "" : "";
    const after = newTitle(before, g);
    if (after === before) {
      if (!g) out.push({ before, after, note: "性別が分からないので変更なし" });
      continue;
    }
    if (dry) {
      out.push({ before, after, note: g ? undefined : "性別が分からないので(仮)だけ外す" });
      continue;
    }
    const res = await ttUpdateTitle(s, cal, r, after);
    out.push({ before, after, ok: res.ok, error: res.ok ? undefined : `${res.status} ${res.error ?? ""}` });
  }
  return Response.json({ 確認だけ: dry, 件数: out.length, 結果: out });
}
