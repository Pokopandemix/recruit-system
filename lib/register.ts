// 応募者の登録（サーバー側）：重複チェック→アプリ・スプシのうち「まだ無い方」にだけ登録→新しい人はTimeTreeにも
// 画面を閉じても最後まで進むよう、API側で全部やる
import { supabase, normKana, normPhone, type EntryData } from "@/lib/supabase";
import { findInApp, sameHit, type Hit } from "@/lib/dup";
import { callGas } from "@/lib/gas";
import { ttLogin, ttCalendarId, ttCreateEvents } from "@/lib/timetree";
import { ttNote, ttTitle } from "@/lib/messages";

export type RegisterResult = { done: string; tt?: string; ttFailed?: boolean; hits?: Hit[]; sheetErr?: string | null; error?: string };

async function sheetCheck(f: EntryData): Promise<{ hits: Hit[]; err: string | null }> {
  try {
    const { json: j } = await callGas({ action: "check", data: f });
    if (j.error) return { hits: [], err: String(j.detail ? `${j.error} / ${j.detail}` : j.error) };
    return { hits: ((j.hits as Hit[]) ?? []).map((h) => ({ ...h, where: "応募管理スプシ" as const })), err: null };
  } catch {
    return { hits: [], err: "スプシに接続できませんでした" };
  }
}

async function addTT(f: EntryData, start: number): Promise<{ ok: boolean; text: string }> {
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR) return { ok: false, text: "TimeTreeの設定がありません" };
  try {
    const s = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
    const id = await ttCalendarId(s, TIMETREE_CALENDAR);
    const j = (await ttCreateEvents(s, id, [
      { title: ttTitle(f).slice(0, 100), note: ttNote(f).slice(0, 3000), start, minutes: 10, color: "gray" },
    ])) as { results?: { ok: boolean; error?: string }[]; label?: string; labels?: string[] };
    const r = j.results?.[0];
    if (!r?.ok) return { ok: false, text: r?.error ?? "TimeTree失敗" };
    const label = j.label ? `（ラベル: ${j.label}）` : `（グレーのラベルが見つからず: ${(j.labels ?? []).join(" / ")}）`;
    return { ok: true, text: `TimeTreeに登録しました${label}` };
  } catch (e) {
    return { ok: false, text: `TimeTree失敗: ${(e as Error).message}` };
  }
}

// exclude：対象外の理由（あればアプリは不採用・スプシのSTは対象外・TimeTreeなし）
export async function registerEntry(
  f: EntryData,
  start: number,
  known?: { hits: Hit[]; sheetErr: string | null },
  exclude?: string | null
): Promise<RegisterResult> {
  const who = f.name_kanji || f.name_kana || "";
  // 画面で確認済みならその結果を使う（スプシの確認は遅いので）
  let hits: Hit[], sheetErr: string | null;
  if (known) ({ hits, sheetErr } = known);
  else {
    const [app, sheet] = await Promise.all([findInApp(f), sheetCheck(f)]);
    hits = [...sheet.hits, ...app].sort((a, b) => b.matches.length - a.matches.length);
    sheetErr = sheet.err;
  }
  const inApp = hits.some((h) => h.where === "アプリ" && sameHit(h));
  const inSheet = hits.some((h) => h.where === "応募管理スプシ" && sameHit(h));
  if (inApp && inSheet) return { done: `${who} はアプリ・スプシとも登録済みです（登録しませんでした）`, hits, sheetErr };
  const ng = exclude ? { active: false, end_type: "不採用", dropout_reason: `対象外（${exclude}）` } : { active: true, in_call: true }; // 対応中タブへ

  if (!inApp) {
    const payload = Object.fromEntries(
      Object.entries(f).map(([k, v]) => [k, k === "phone" ? normPhone(v) || null : k === "name_kana" ? normKana(v) || null : v?.trim() || null])
    );
    const { error } = await supabase.from("applicants").insert({ ...payload, stage: "応募", ...ng, sources: "応募管理アプリ" });
    if (error) return { done: "", error: error.message, hits, sheetErr };
  }
  const appNote = inApp ? "アプリは登録済み" : exclude ? `対象外（${exclude}）でアプリに不採用登録` : "アプリに登録しました";
  const isNew = !inApp && !inSheet && !exclude; // TimeTreeは、アプリにもスプシにも無かった新しい人だけ

  const sheetJob = (async () => {
    if (inSheet) return "・スプシは登録済み";
    if (sheetErr) return `・スプシ未確認のため追記していません（${sheetErr}）`;
    try {
      const { json: j } = await callGas({
        action: "append",
        // スプシのメモ欄には書かない（メモになる項目は送らない）
        data: {
          ...f,
          phone: normPhone(f.phone),
          name_kana: normKana(f.name_kana),
          memo: "",
          days_per_week: "",
          job: "",
          other_applications: "",
          start_available: "",
          visit_at: "",
          impression: "",
          st: exclude ? "対象外" : "",
        },
      });
      return j.error ? `・スプシ追記失敗: ${j.error}` : `・スプシ${j.row}行目に追記`;
    } catch {
      return "・スプシ追記失敗";
    }
  })();
  const [sheetNote, tt] = await Promise.all([sheetJob, isNew ? addTT(f, start) : Promise.resolve(null)]);
  return { done: `${who}：${appNote}${sheetNote}`, tt: tt?.text, ttFailed: tt ? !tt.ok : false, hits, sheetErr };
}
