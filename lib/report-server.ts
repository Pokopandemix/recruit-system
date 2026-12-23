// 日報・月報：データを読んで集計し、履歴に保存する（サーバー側だけ）
import { supabase } from "@/lib/supabase";
import { polishReasons } from "@/lib/polish";
import { fetchSheets, mergeSheets } from "@/lib/report-sheets";
import { buildReport, todayJst, DEFAULT_SETTINGS, REPORT_COLUMNS, RULE_VERSION, type Answer, type Hist, type TTFirst, type ReportResult, type ReportRow, type ReportSettings } from "@/lib/report";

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

// スプシの読み込みは時間がかかるので、同じ範囲なら3分間は前回の結果を使う（確認に答えるたびの再計算を速く）
const sheetCache = new Map<string, { at: number; p: Promise<Awaited<ReturnType<typeof fetchSheets>>> }>();
function cachedSheets(from: string) {
  const c = sheetCache.get(from);
  if (c && Date.now() - c.at < 3 * 60000) return c.p;
  const p = fetchSheets(from);
  sheetCache.set(from, { at: Date.now(), p });
  p.catch(() => sheetCache.delete(from));
  return p;
}

export type Loaded = { result: ReportResult; settings: ReportSettings; fetchedAt: string; companies: string[]; areas: string[] };
export async function computeReport(day: string): Promise<Loaded> {
  // スプシ（応募管理・合格者）も同時に読む（前月の2か月前から）
  const d0 = new Date(`${day}T00:00:00+09:00`);
  const sheetFrom = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() - 3, 1)).toISOString().slice(0, 10);
  const t0 = Date.now();
  let tSheet = 0;
  const sheetFetch = cachedSheets(sheetFrom)
    .then((v) => ((tSheet = Date.now() - t0), v))
    .catch((e: Error) => e);
  const [settings, appRows, hist, answers] = await Promise.all([
    loadSettings(),
    all<ReportRow>("applicants", REPORT_COLUMNS),
    all<Hist>("status_history", "applicant_id,stage,changed_at"),
    all<Answer>("report_answers", "applicant_id,kind,ref,answer,note,fp,created_at"),
  ]);
  const tDb = Date.now() - t0;
  const sheets = await sheetFetch;
  if (sheets instanceof Error) throw new Error(`スプシが読めませんでした（${sheets.message}）`);
  const merged = mergeSheets(appRows, sheets, todayJst());
  const rows = merged.rows;
  // 日報は応募管理スプシ・合格表（＋アプリ）だけで出す。TimeTreeはアプリが毎朝取り込んでいるので、ここでは読まない
  const tt: TTFirst[] = [];
  let result = buildReport(rows, hist, answers, settings, day, new Date(), tt, {}, null, null, merged.applies);
  // 一次落ち理由をAIで整える（失敗したら元の文のまま）
  const reasons = result.daily.fallen.map((f) => f.reason).filter(Boolean);
  if (reasons.length) {
    try {
      const polish = await polishReasons(reasons);
      result = buildReport(rows, hist, answers, settings, day, new Date(), tt, polish, null, null, merged.applies);
    } catch (e) {
      result.notes.push(`落ち理由の文章をAIで整えられませんでした（${(e as Error).message}）`);
    }
  }
  result.notes.push(`読み込み時間：全体${((Date.now() - t0) / 1000).toFixed(1)}秒（スプシ${(tSheet / 1000).toFixed(1)}秒・アプリ${(tDb / 1000).toFixed(1)}秒）`);
  result.notes.push(`スプシ：応募${sheets.apply.length}行・合格者${sheets.passer.length}行を照合（アプリにいない${merged.added.length}人をスプシから追加${merged.added.length ? `：${merged.added.slice(0, 30).join("、")}` : ""}）`);
  const companies = [...new Set(rows.map((r) => (/universe/i.test(r.company ?? "") ? "universe" : "Antrace")))].sort();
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
