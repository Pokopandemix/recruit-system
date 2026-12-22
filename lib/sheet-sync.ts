// 応募管理スプシ・合格表 → アプリ（スプシに書いてある結果をアプリの応募者に反映する）
// 名前の照合は日報と同じ（電話→カナ→漢字、同名は年齢・応募日で絞る）。スプシにいてアプリにいない人は追加しない
import { supabase, deriveStage, fromIsoDate, STEPS } from "@/lib/supabase";
import { fetchSheets, mergeSheets } from "@/lib/report-sheets";
import { REPORT_COLUMNS, parseDay, type ReportRow } from "@/lib/report";

type Row = ReportRow & { stage: string; ob_person?: string | null; [k: string]: unknown };
export type SyncChange = { id: string; name: string; changes: string[] };

const blank = (v: unknown) => v == null || String(v).trim() === "";
const STEP_COLS = STEPS.map((s) => s.key).join(",");
// 合格表の採用後の列（GASが返す順。0〜13は既存の列）
const EXTRA = [
  ["ob_person", 14, "OB者"],
  ["close_person", 15, "クロ面者"],
  ["pass_contact", 16, "合格連絡"],
  ["orientation", 17, "オリテ日"],
  ["pretraining", 18, "入社前研修"],
  ["leader_intro", 19, "リーダー紹介"],
  ["ceo_meeting", 20, "社長面談日"],
  ["assignment", 21, "配属先"],
  ["resign", 22, "退社"],
  ["phase", 12, "フェーズ"],
] as const;
const DROP = /辞退|不通/;

export async function syncSheets(apply: boolean, days = 120): Promise<{ changed: SyncChange[]; checked: number }> {
  const from = new Date(Date.now() - days * 864e5 + 9 * 3600e3).toISOString().slice(0, 10);
  const sheets = await fetchSheets(from);
  const cols = [...new Set([...REPORT_COLUMNS.split(","), ...STEP_COLS.split(","), "stage", ...EXTRA.map((e) => e[0])])].join(",");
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
        if (d) put("second_interview_at", `${d.slice(0, 4)}/${fromIsoDate(d)}`, "二次面接日");
      }
      // 採用後の動き（スプシに書いてあれば上書き）
      const raw = (m.passer_raw ?? []) as unknown[];
      const v = (i: number) => String(raw[i] ?? "").trim();
      for (const [k, i, label] of EXTRA) if (v(i) && v(i) !== String(o[k] ?? "")) put(k, v(i), label);
      const past = (i: number) => {
        const d = v(i) && parseDay(v(i), today);
        return !!d && d <= today;
      };
      if (/〇|○/.test(v(16)) && !o.pass_notified) put("pass_notified", true, "合格連絡チェック");
      if (past(17) && !/オリテ前辞退|合格連絡不通/.test(v(12)) && !o.orientation_done) put("orientation_done", true, "オリテチェック");
      if (past(20) && !o.ceo_done) put("ceo_done", true, "社長面談チェック");
      // 終了：アンクロ・OB×＝不採用／辞退・不通・退社＝脱落
      if (o.active) {
        const close = String(m.close_result ?? "");
        if (/アンクロ/.test(close) || (!close && /[×✕]/.test(String(m.ob_result ?? "")))) {
          put("active", false, "対応中");
          put("end_type", "不採用", "終了");
        } else if (DROP.test(v(12)) || m.ob_visit === "辞退" || v(22)) {
          put("active", false, "対応中");
          put("end_type", "脱落", "終了");
          put("dropout_reason", DROP.test(v(12)) ? v(12) : v(22) ? "退社" : "OB辞退", "理由");
        }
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
