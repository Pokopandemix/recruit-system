// 一次面談の結果をTimeTreeに反映：一次面談の予定（グレー）のタイトル冒頭に「落ち：」などを付け、メモをアプリの内容で更新
import { supabase, type Applicant } from "@/lib/supabase";
import { ttFindEvent } from "@/lib/tt-find";
import { ttNote } from "@/lib/messages";
import { ttLogin, ttCalendarId, ttUpdateEvent, ttAddComment } from "@/lib/timetree";

export const runtime = "nodejs";
export const maxDuration = 60;

const RESULTS = ["落ち", "保留", "通過", "辞退"] as const;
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
    const ev = await ttFindEvent(s, cal, p, "first");
    if (!ev) return Response.json({ error: "TimeTreeに一次面談の予定が見つかりませんでした" }, { status: 404 });

    const title = `${res ? `${res}：` : ""}${baseTitle(String(ev.title ?? ""))}`.slice(0, 100);
    const why = (reason ?? p.dropout_reason ?? "").trim();
    // 落ちの理由はコメントに付ける（付けられなかったときだけメモの先頭に書く）
    let commented = false, tried: string[] = [];
    if (res === "落ち" && why) {
      const c = await ttAddComment(s, cal, String(ev.uuid ?? ev.id ?? ""), `落ち：${why}`);
      commented = c.ok;
      tried = c.tried;
    }
    const note = [res === "落ち" && why && !commented ? `落ち：${why}` : "", ttNote(p as never, true)].filter(Boolean).join("\n").slice(0, 3000);
    const r = await ttUpdateEvent(s, cal, ev, { title, note });
    if (!r.ok) return Response.json({ error: `TimeTreeの更新に失敗しました（${r.status}）${r.error ?? ""}` }, { status: 502 });
    const cm = res === "落ち" && why ? (commented ? "・理由をコメントに追加" : `・コメント不可のためメモに記載（${tried.join(" ")}）`) : "";
    return Response.json({ ok: true, title, message: cm });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
