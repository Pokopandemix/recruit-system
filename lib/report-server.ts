// 日報・月報：データを読んで集計し、履歴に保存する（サーバー側だけ）
import { supabase } from "@/lib/supabase";
import { fetchTtFirsts, loadTtFirsts, loadTtObs, loadTtStarts } from "@/lib/tt-first";
import { polishReasons } from "@/lib/polish";
import { fetchSheets, mergeSheets } from "@/lib/report-sheets";
import { buildReport, todayJst, DEFAULT_SETTINGS, REPORT_COLUMNS, RULE_VERSION, type Answer, type Hist, type TTFirst, type TTOb, type TTStart, type ReportResult, type ReportRow, type ReportSettings } from "@/lib/report";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function all<T>(table: string, cols: string, filter?: (q: any) => any): Promise<T[]> {
  const page = (from: number, count = false) => {
    let q = supabase.from(table).select(cols, count ? { count: "exact" } : undefined).range(from, from + 999);
    if (filter) q = filter(q);
    return q;
  };
  const first = await page(0, true);
  if (first.error) throw new Error(`${table}：${first.error.message}`);
  const out = [...((first.data ?? []) as T[])];
  const total = first.count ?? 0;
  if ((first.data ?? []).length < 1000 || total <= 1000) return out;
  // 2ページ目以降はまとめて同時に取る
  const rest = await Promise.all(Array.from({ length: Math.ceil(total / 1000) - 1 }, (_, i) => page((i + 1) * 1000)));
  for (const r of rest) {
    if (r.error) throw new Error(`${table}：${r.error.message}`);
    out.push(...((r.data ?? []) as T[]));
  }
  return out;
}

export async function loadSettings(): Promise<ReportSettings> {
  const { data, error } = await supabase.from("report_settings").select("value").eq("key", "main").maybeSingle();
  if (error) throw new Error(/report_settings/.test(error.message) ? "先にSupabaseで 017_reports.sql を実行してください" : error.message);
  return { ...DEFAULT_SETTINGS, ...((data?.value as Partial<ReportSettings>) ?? {}) };
}

export type Loaded = { result: ReportResult; settings: ReportSettings; fetchedAt: string; companies: string[]; areas: string[] };
export async function computeReport(day: string): Promise<Loaded> {
  // TimeTreeの取得はDBの読み込みと同時に始める（読めなくても集計は続ける）
  const ttFetch = fetchTtFirsts().catch((e: Error) => e);
  // スプシ（応募管理・合格者）も同時に読む（前月の2か月前から）
  const d0 = new Date(`${day}T00:00:00+09:00`);
  const sheetFrom = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() - 3, 1)).toISOString().slice(0, 10);
  const sheetFetch = fetchSheets(sheetFrom).catch((e: Error) => e);
  const [settings, appRows, hist, answers] = await Promise.all([
    loadSettings(),
    all<ReportRow>("applicants", REPORT_COLUMNS),
    all<Hist>("status_history", "applicant_id,stage,changed_at"),
    all<Answer>("report_answers", "applicant_id,kind,ref,answer,note,fp,created_at"),
  ]);
  const sheets = await sheetFetch;
  if (sheets instanceof Error) throw new Error(`スプシが読めませんでした（${sheets.message}）`);
  const merged = mergeSheets(appRows, sheets, todayJst());
  const rows = merged.rows;
  // TimeTreeの一次面談（先月の初めから）
  let tt: TTFirst[] = [];
  let ttOb: TTOb[] | null = null;
  let ttStart: TTStart[] | null = null;
  let ttError = "";
  try {
    const fetched = await ttFetch;
    if (fetched instanceof Error) throw fetched;
    const d = new Date(`${day}T00:00:00+09:00`);
    const from = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
    tt = await loadTtFirsts(rows, from, fetched);
    try {
      ttOb = await loadTtObs(rows, from, fetched);
      ttStart = await loadTtStarts(rows, from, fetched);
    } catch (e) {
      ttError = (e as Error).message;
    }
  } catch (e) {
    ttError = (e as Error).message;
  }
  if (ttError) throw new Error(`TimeTreeが読めませんでした（${ttError}）。少し待ってからもう一度「集計」を押してください`);
  let result = buildReport(rows, hist, answers, settings, day, new Date(), tt, {}, ttOb, ttStart, merged.applies);
  // 一次落ち理由をAIで整える（失敗したら元の文のまま）
  const reasons = result.daily.fallen.map((f) => f.reason).filter(Boolean);
  if (reasons.length) {
    try {
      const polish = await polishReasons(reasons);
      result = buildReport(rows, hist, answers, settings, day, new Date(), tt, polish, ttOb, ttStart, merged.applies);
    } catch (e) {
      result.notes.push(`落ち理由の文章をAIで整えられませんでした（${(e as Error).message}）`);
    }
  }
  result.notes.push(`スプシ：応募${sheets.apply.length}行・合格者${sheets.passer.length}行を照合（アプリにいない${merged.added.length}人をスプシから追加${merged.added.length ? `：${merged.added.slice(0, 30).join("、")}` : ""}）`);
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
