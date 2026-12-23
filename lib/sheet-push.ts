// アプリ → 応募管理スプシ（ST）・合格表（OB〜採用後の項目）
// スプシが空欄のところだけ書く（スプシに書いてある値は上書きしない）。名前の照合は日報と同じ
import { supabase, secondAt, toIsoDate, type Applicant } from "@/lib/supabase";
import { callGas } from "@/lib/gas";
import { fetchSheets, mergeSheets } from "@/lib/report-sheets";
import { REPORT_COLUMNS, parseDay, type ReportRow } from "@/lib/report";

export type PushChange = { id: string; name: string; changes: string[] };
type Row = ReportRow & Partial<Applicant>;

const EXTRA_COLS =
  "stage,interview_done,ob_person,close_person,pass_contact,orientation,pretraining,leader_intro,ceo_meeting,phase,assignment,resign,job_title,desired_job,email,pass_notified";
const DONE_OF: Record<string, string> = { 来社: "実施", 来社なし: "未実施", 辞退: "辞退", リスケ: "リスケ" };
const blank = (v: unknown) => v == null || String(v).trim() === "";

// 合格表の列（GASが返す順）と、アプリの値。date=日付の列
const COLS: { i: number; sheet: string; get: (a: Row) => string | null | undefined; date?: boolean }[] = [
  { i: 7, sheet: "実施/未実施", get: (a) => (a.ob_visit ? DONE_OF[a.ob_visit] : null) },
  { i: 8, sheet: "対面/zoom", get: (a) => a.meet_type },
  { i: 9, sheet: "OB結果", get: (a) => a.ob_result },
  { i: 10, sheet: "クロ面結果", get: (a) => a.close_result },
  { i: 11, sheet: "スタート予定日", get: (a) => toIsoDate(a.start_date) || a.start_date, date: true },
  { i: 12, sheet: "フェーズ", get: (a) => a.phase || (a.started ? "スタート" : null) },
  { i: 13, sheet: "二次面接日", get: (a) => toIsoDate(secondAt(a as Applicant)) || null, date: true },
  { i: 14, sheet: "OB者", get: (a) => a.ob_person },
  { i: 15, sheet: "クロ面者", get: (a) => a.close_person },
  { i: 16, sheet: "合格連絡", get: (a) => a.pass_contact },
  { i: 17, sheet: "オリテ予定日", get: (a) => a.orientation },
  { i: 18, sheet: "入社前研修日", get: (a) => toIsoDate(a.pretraining) || a.pretraining, date: true },
  { i: 19, sheet: "リーダー紹介日", get: (a) => a.leader_intro },
  { i: 20, sheet: "社長面談予定日", get: (a) => toIsoDate(a.ceo_meeting) || a.ceo_meeting, date: true },
  { i: 21, sheet: "配属先拠点", get: (a) => a.assignment },
  { i: 22, sheet: "退社", get: (a) => toIsoDate(a.resign) || a.resign, date: true },
];

export async function pushSheets(apply: boolean, days = 2): Promise<{ changed: PushChange[]; failed: string[] }> {
  const from = new Date(Date.now() - days * 864e5 + 9 * 3600e3).toISOString().slice(0, 10);
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  // スプシは1年分読む（対象の人が古い行で載っているのを見落として、行を二重に足さないように）
  const sheets = await fetchSheets(new Date(Date.now() - 365 * 864e5 + 9 * 3600e3).toISOString().slice(0, 10));
  const cols = [...new Set([...REPORT_COLUMNS.split(","), ...EXTRA_COLS.split(",")])].join(",");
  const rows: Row[] = [];
  for (let p = 0; ; p++) {
    const { data, error } = await supabase.from("applicants").select(cols).range(p * 1000, p * 1000 + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as unknown as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  const merged = mergeSheets(rows, sheets, today).rows as Row[];
  const changed: PushChange[] = [];
  const failed: string[] = [];

  for (const m of merged) {
    const a = byId.get(m.id);
    if (!a || m.sheet) continue;
    // 対象は直近（days日）に応募した人か、アプリで更新した人だけ
    const applied = parseDay(a.apply_date, today) ?? a.created_at.slice(0, 10);
    const touched = new Date(new Date(a.updated_at).getTime() + 9 * 3600e3).toISOString().slice(0, 10);
    if (applied < from && touched < from) continue;
    const name = a.name_kanji || a.name_kana || "";
    const why: string[] = [];
    const jobs: (() => Promise<void>)[] = [];

    // 応募管理のST（空欄のときだけ）
    if (m.in_apply && !m.apply_st_res) {
      const result = a.pass_first ? "通過" : !a.active && a.end_type === "不採用" && a.first_at && !/対象外|辞退/.test(a.dropout_reason ?? "") ? "落ち" : null;
      if (result) {
        why.push(`応募管理ST：空 → ${result === "通過" ? "〇" : "落ち"}`);
        jobs.push(async () => {
          const { json } = await callGas({ action: "firstResult", data: { name_kanji: a.name_kanji, name_kana: a.name_kana, phone: a.phone, result } });
          if (json.error) throw new Error(String(json.error));
        });
      }
    }

    // 合格表（一次通過した人。いなければ行を足す）
    if (a.pass_first) {
      const raw = (m.passer_raw ?? []) as string[];
      const full = raw.length >= 23; // GASが新しい（採用後の列も返す）ときだけ、その列を比べる
      const values: Record<string, string> = {};
      const dates: string[] = [];
      for (const c of COLS) {
        if (m.passer && (c.i >= raw.length || (!full && c.i > 13))) continue;
        const v = c.get(a);
        if (blank(v) || (m.passer && !blank(raw[c.i]))) continue;
        values[c.sheet] = String(v).trim();
        if (c.date && /^\d{4}-\d{2}-\d{2}$/.test(values[c.sheet])) dates.push(c.sheet);
      }
      if (!m.passer) why.push("合格表に行を追加");
      if (Object.keys(values).length) why.push(`合格表：${Object.entries(values).map(([k, v]) => `${k}=${v}`).join("・")}`);
      if (!m.passer || Object.keys(values).length)
        jobs.push(async () => {
          const { json } = await callGas({
            action: "passerSet",
            data: {
              name_kanji: a.name_kanji, name_kana: a.name_kana, gender: a.gender, age: a.age, source: a.source, location: a.location,
              apply_date: (toIsoDate(a.apply_date) || "").replace(/-/g, "/") || a.apply_date, job: a.job_title || a.desired_job,
              values, dates,
            },
          });
          if (json.error) throw new Error(String(json.error));
        });
    }
    if (!why.length) continue;
    changed.push({ id: a.id, name, changes: why });
    if (apply)
      for (const j of jobs)
        await j().catch((e) => failed.push(`${name}：${(e as Error).message}`));
  }
  return { changed, failed };
}
