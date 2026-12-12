// 日報・月報：データを読んで集計し、履歴に保存する（サーバー側だけ）
import { supabase } from "@/lib/supabase";
import { loadTtFirsts } from "@/lib/tt-first";
import { polishReasons } from "@/lib/polish";
import { buildReport, DEFAULT_SETTINGS, REPORT_COLUMNS, RULE_VERSION, type Answer, type Hist, type TTFirst, type ReportResult, type ReportRow, type ReportSettings } from "@/lib/report";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function all<T>(table: string, cols: string, filter?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(table).select(cols).range(from, from + 999);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}：${error.message}`);
    out.push(...((data ?? []) as T[]));
    if ((data ?? []).length < 1000) return out;
  }
}

export async function loadSettings(): Promise<ReportSettings> {
  const { data, error } = await supabase.from("report_settings").select("value").eq("key", "main").maybeSingle();
  if (error) throw new Error(/report_settings/.test(error.message) ? "先にSupabaseで 017_reports.sql を実行してください" : error.message);
  return { ...DEFAULT_SETTINGS, ...((data?.value as Partial<ReportSettings>) ?? {}) };
}

export type Loaded = { result: ReportResult; settings: ReportSettings; fetchedAt: string; companies: string[]; areas: string[] };
export async function computeReport(day: string): Promise<Loaded> {
  const settings = await loadSettings();
  const [rows, hist, answers] = await Promise.all([
    all<ReportRow>("applicants", REPORT_COLUMNS),
    all<Hist>("status_history", "applicant_id,stage,changed_at"),
    all<Answer>("report_answers", "applicant_id,kind,ref,answer,note,fp,created_at"),
  ]);
  // TimeTreeの一次面談（先月の初めから）。読めなくても集計は続ける
  let tt: TTFirst[] = [];
  let ttError = "";
  try {
    const d = new Date(`${day}T00:00:00+09:00`);
    const from = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
    tt = await loadTtFirsts(rows, from);
  } catch (e) {
    ttError = (e as Error).message;
  }
  let result = buildReport(rows, hist, answers, settings, day, new Date(), tt);
  // 一次落ち理由をAIで整える（失敗したら元の文のまま）
  const reasons = result.daily.fallen.map((f) => f.reason).filter(Boolean);
  if (reasons.length) {
    try {
      const polish = await polishReasons(reasons);
      result = buildReport(rows, hist, answers, settings, day, new Date(), tt, polish);
    } catch (e) {
      result.notes.push(`落ち理由の文章をAIで整えられませんでした（${(e as Error).message}）`);
    }
  }
  if (ttError) result.notes.push(`TimeTreeの一次面談が読めませんでした（${ttError}）。アプリの一次の日時だけで数えています`);
  const companies = [...new Set(rows.map((r) => (r.company ?? "").trim() || "Antrace"))].sort();
  const areas = [...new Set(rows.map((r) => (r.location ?? "").trim()).filter((l) => l && l !== "東京" && l !== "大阪"))].sort();
  return { result, settings, fetchedAt: new Date().toISOString(), companies, areas };
}

// 完成版（確認事項なし）を保存。同じ内容が最新なら保存しない
export async function saveRun(r: ReportResult, auto: boolean, error?: string) {
  const status = error ? "取得エラー" : r.questions.length ? "確認待ち" : "作成完了";
  const { data: last } = await supabase
    .from("report_runs")
    .select("status,daily,monthly,pending")
    .eq("target_date", r.day)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last && last.status === status && last.daily === r.dailyText && last.monthly === r.monthlyText && last.pending === r.questions.length)
    return { saved: false, status };
  const summary = {
    日報: { 応募: r.daily.apply.応募.length, 有効: r.daily.apply.有効.length, OB設置: r.daily.apply.OB設置.length },
    月報: { 応募: r.month.apply.応募.length, 有効: r.month.apply.有効.length, OB設置: r.month.apply.OB設置.length },
    確認事項: r.questions.map((q) => `${q.title}：${q.name}`),
  };
  const { error: e } = await supabase.from("report_runs").insert({
    target_date: r.day,
    status,
    pending: r.questions.length,
    daily: error ? null : r.dailyText,
    monthly: error ? null : r.monthlyText,
    summary,
    rule_version: RULE_VERSION,
    auto,
    error: error ?? null,
  });
  if (e) throw new Error(e.message);
  return { saved: true, status };
}
