// 応募管理スプシ・合格表 → アプリ（スプシに書いてある結果をアプリの応募者に反映する）
// 名前の照合は日報と同じ（電話→カナ→漢字、同名は年齢・応募日で絞る）。スプシにいてアプリにいない人は追加しない
import { supabase, deriveStage, fromIsoDate, STEPS } from "@/lib/supabase";
import { fetchSheets, mergeSheets } from "@/lib/report-sheets";
import { REPORT_COLUMNS, parseDay, type ReportRow } from "@/lib/report";

type Row = ReportRow & { stage: string; ob_person?: string | null; [k: string]: unknown };
export type SyncChange = { id: string; name: string; changes: string[] };

const blank = (v: unknown) => v == null || String(v).trim() === "";
const STEP_COLS = STEPS.map((s) => s.key).join(",");

export async function syncSheets(apply: boolean, days = 120): Promise<{ changed: SyncChange[]; checked: number }> {
  const from = new Date(Date.now() - days * 864e5 + 9 * 3600e3).toISOString().slice(0, 10);
  const sheets = await fetchSheets(from);
  const cols = [...new Set([...REPORT_COLUMNS.split(","), ...STEP_COLS.split(","), "stage"])].join(",");
  const rows: Row[] = [];
  for (let p = 0; ; p++) {
    const { data, error } = await supabase.from("applicants").select(cols).range(p * 1000, p * 1000 + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as unknown as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const merged = mergeSheets(rows, sheets, today).rows as Row[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const changed: SyncChange[] = [];

  for (const m of merged) {
    const o = byId.get(m.id);
    if (!o || m.sheet) continue;
    const patch: Record<string, unknown> = {};
    const why: string[] = [];
    const put = (k: string, v: unknown, label: string) => {
      if (String(o[k as keyof Row] ?? "") === String(v ?? "")) return;
      patch[k] = v;
      why.push(`${label}：${o[k as keyof Row] ?? "空"} → ${v ?? "空"}`);
    };
    // 空欄だけ埋める項目
    for (const [k, label] of [["source", "媒体"], ["gender", "性別"], ["age", "年齢"]] as const) if (blank(o[k]) && !blank(m[k])) put(k, m[k], label);
    if (!blank(m.location) && /^(東京|大阪)$/.test(String(m.location)) && o.location !== m.location) put("location", m.location, "地域");

    // 応募管理のST
    if (m.sheet_first === "通過" && !o.pass_first) put("pass_first", true, "一次通過");
    if (!m.passer && !o.pass_first && o.active && m.apply_st_res === "落ち") {
      put("active", false, "対応中");
      put("end_type", "不採用", "終了");
    }
    if (!m.passer && !o.pass_first && o.active && m.apply_st_res === "集計対象外") {
      put("active", false, "対応中");
      put("end_type", "不採用", "終了");
      put("dropout_reason", "対象外", "理由");
    }

    // 合格表（OB・クロ面・スタート）
    if (m.passer) {
      if (!blank(m.ob_visit) && m.ob_visit !== o.ob_visit) put("ob_visit", m.ob_visit, "来社");
      if (m.ob_visit === "来社" && !o.visited) put("visited", true, "来社チェック");
      if (!blank(m.ob_result) && m.ob_result !== o.ob_result) put("ob_result", m.ob_result, "OB結果");
      if (!blank(m.close_result) && m.close_result !== o.close_result) {
        put("close_result", m.close_result, "クロ面結果");
        if (m.hired !== o.hired) put("hired", m.hired, "採用");
      }
      if (!blank(m.meet_type) && m.meet_type !== o.meet_type) put("meet_type", m.meet_type, "対面/zoom");
      if (blank(o.second_interview_at) && !blank(m.second_interview_at)) {
        const d = parseDay(String(m.second_interview_at), today);
        if (d) put("second_interview_at", fromIsoDate(d), "二次面接日");
      }
      if (m.started && !o.started) put("started", true, "スタート");
      if (blank(o.start_date) && !blank(m.start_date)) {
        const d = parseDay(String(m.start_date), today);
        if (d) put("start_date", fromIsoDate(d), "スタート日");
      }
    }
    if (!Object.keys(patch).length) continue;
    // ステータス（進捗チェックのいちばん先）。チェックを入れたら手前も入れる
    const flags = { ...o, ...patch } as Record<string, unknown>;
    const idx = STEPS.reduce((n, s, i) => (flags[s.key] ? i : n), -1);
    for (let i = 0; i < idx; i++) if (!flags[STEPS[i].key]) patch[STEPS[i].key] = flags[STEPS[i].key] = true;
    const stage = deriveStage(flags as Parameters<typeof deriveStage>[0]);
    if (stage !== o.stage) patch.stage = stage;
    changed.push({ id: o.id, name: o.name_kanji || o.name_kana || "", changes: why });
    if (apply) {
      const { error } = await supabase.from("applicants").update(patch).eq("id", o.id);
      if (error) throw new Error(`${o.name_kanji}：${error.message}`);
    }
  }
  return { changed, checked: rows.length };
}
