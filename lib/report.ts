import type { SheetApply } from "@/lib/report-sheets";
// 採用日報・月報の集計（数字はすべてここで計算する。文章生成には頼らない）
// 日付はすべて日本時間。日付だけの値は「その日」、時刻つきは日本時間に直して日付を取る
const IMPORT_DAY = "2026-12-06";
export const RULE_VERSION = "2026-12-r2"; // r2：応募管理スプシ・合格表だけで集計（TimeTreeは読まない）

export type ReportRow = {
  id: string;
  name_kanji: string;
  name_kana: string | null;
  gender: string | null;
  age: string | null;
  phone: string | null;
  source: string | null;
  company: string | null;
  location: string | null;
  apply_date: string | null;
  created_at: string;
  updated_at: string;
  first_at: string | null;
  pass_first: boolean;
  visited: boolean;
  hired: boolean;
  started: boolean;
  active: boolean;
  end_type: string | null;
  dropout_reason: string | null;
  hold_since: string | null;
  second_interview_at: string | null;
  ob_visit: string | null;
  ob_result: string | null;
  close_result: string | null;
  meet_type: string | null;
  start_date: string | null;
  start_available: string | null;
  setup_date?: string | null; // スプシから取り込んだ設置日
  phone_date?: string | null; // スプシから取り込んだ電話（一次）の日
  sheet_first?: string | null; // スプシの一次結果（合格者スプシ＝通過、応募管理のST）
  passer?: boolean; // 合格者スプシに載っている（一次通過＝OB設置）
  sheet?: boolean; // アプリにいない、スプシだけの人
  apply_first_day?: string | null; // 応募管理スプシの一次面談日
  apply_st_res?: string | null; // 応募管理スプシのSTの一次結果（通過・落ち・集計対象外）
  apply_pass?: boolean; // 応募管理スプシのSTが〇（日報の通過数＝OB設置はこの人だけ）
  passer_raw?: string[]; // 合格表の行（アプリへの反映用）
  in_apply?: boolean; // 応募管理スプシに行がある
};
export const REPORT_COLUMNS =
  "id,name_kanji,name_kana,gender,age,phone,source,company,location,apply_date,created_at,updated_at,first_at,pass_first,visited,hired,started,active,end_type,dropout_reason,hold_since,second_interview_at,ob_visit,ob_result,close_result,meet_type,start_date,start_available,setup_date,phone_date";

// TimeTreeの「電話」予定（一次面談）。id はアプリの応募者に一致したときだけ
export type TTStart = { id: string | null; name: string; day: string; title: string };
export type TTOb = { id: string | null; name: string; day: string; time: string; at: number; res: string | null; area: string; title: string; created: string | null };
export type TTFirst = { id: string | null; name: string; day: string; time: string; at: number; res: string | null; title: string };
export type Hist = { applicant_id: string; stage: string; changed_at: string };
export type Answer = { applicant_id: string; kind: string; ref: string; answer: string; note: string | null; fp: string; created_at?: string };
export type ReportSettings = {
  ageMax: number | null; // 有効応募の年齢上限（null＝年齢で分けない）
  companies: string[] | null; // 集計する会社（null＝すべて）
  wantedlyObAsFirst: boolean; // WantedlyのOB設置を一次実施・通過として数える
  areaMap: Record<string, "東京" | "大阪" | "不明">; // 東京・大阪以外の地域の振り分け
};
export const DEFAULT_SETTINGS: ReportSettings = { ageMax: 39, companies: null, wantedlyObAsFirst: true, areaMap: {} };

// ===== 日付 =====
const JST = 9 * 3600e3;
export const jstDay = (d: Date) => new Date(d.getTime() + JST).toISOString().slice(0, 10);
export const todayJst = () => jstDay(new Date());
export function addDays(day: string, n: number) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const ymd = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 ? t.toISOString().slice(0, 10) : null;
};
const WD = "日月火水木金土";
export const md = (day: string) => `${+day.slice(5, 7)}/${+day.slice(8, 10)}(${WD[new Date(day + "T00:00:00Z").getUTCDay()]})`;
export const monthStart = (day: string) => day.slice(0, 8) + "01";
export function prevMonthRange(day: string): [string, string] {
  const end = addDays(monthStart(day), -1);
  return [monthStart(end), end];
}
// 文字の日付 → YYYY-MM-DD。年がないときは ref（その人を登録した日）にいちばん近い年
export function parseDay(v: string | null | undefined, ref: string): string | null {
  if (!v) return null;
  const s = String(v).normalize("NFKC").trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    return isNaN(+d) ? null : jstDay(d);
  }
  let m = s.match(/(\d{4})[\/\-年.](\d{1,2})[\/\-月.](\d{1,2})/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = s.match(/(\d{1,2})[\/月](\d{1,2})/);
  if (!m) return null;
  const y0 = +ref.slice(0, 4);
  const cands = [y0 - 1, y0, y0 + 1].map((y) => ymd(y, +m![1], +m![2])).filter((x): x is string => !!x);
  const dist = (x: string) => Math.abs(+new Date(x) - +new Date(ref));
  return cands.sort((a, b) => dist(a) - dist(b))[0] ?? null;
}
const inRange = (d: string | null, [a, b]: [string, string]) => !!d && d >= a && d <= b;

// ===== 区分 =====
const SRC: [RegExp, string][] = [
  [/indeed/i, "Indeed"],
  [/バイトル|baitoru/i, "バイトル"],
  [/^type/i, "type"],
  [/エン転職|en転職/i, "エン転職"],
  [/wantedly|ウォンテッド/i, "Wantedly"],
  [/スポジョバ|spojoba/i, "スポジョバ"],
  [/airワーク|エアワーク|airwork/i, "Airワーク"],
  [/^(hp|ホームページ|form)$/i, "ホームページ"],
  [/学生交流会|企業イベント/, "学生交流会"],
];
export function sourceOf(s: string | null) {
  const t = (s ?? "").normalize("NFKC").trim();
  if (!t) return "不明";
  return SRC.find(([r]) => r.test(t))?.[1] ?? t;
}
const MEDIA_ORDER = ["Indeed", "バイトル", "スポジョバ", "Wantedly", "type", "エン転職", "Airワーク", "ホームページ", "学生交流会"];
export function ageOf(a: string | null): number | null {
  const t = (a ?? "").normalize("NFKC").trim();
  return /^\d{1,3}$/.test(t) ? +t : null;
}
const genderOf = (g: string | null) => (/女/.test(g ?? "") ? "女性" : /男/.test(g ?? "") ? "男性" : "");
const companyOf = (c: string | null) => (/universe/i.test(c ?? "") ? "universe" : "Antrace"); // 担当者名付き（丸山Antrace）も会社でまとめる

export const FIRST_OPTIONS = ["通過", "落ち", "辞退", "リスケ", "入室なし", "電話不通", "未決", "集計対象外"] as const;
export const OB_OPTIONS = ["来社なし", "辞退", "アンクロ", "クローズ", "リスケ", "検討", "未決", "集計対象外"] as const;
const FIRST_SHOW = ["通過", "落ち", "辞退", "リスケ", "入室なし", "電話不通", "未決"];
const OB_SHOW = ["来社なし", "辞退", "アンクロ", "クローズ", "リスケ", "検討", "未決"];
const VISITED = ["アンクロ", "クローズ", "検討", "未決"];
function obMap(v: string | null): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  if (/クローズ|クロ$/.test(t) && !/アンクロ/.test(t)) return "クローズ";
  if (/アンクロ/.test(t)) return "アンクロ";
  if (/検討/.test(t)) return "検討";
  if (/保留|継続|ステイ|未決/.test(t)) return "未決";
  if (/辞退/.test(t)) return "辞退";
  return null;
}

// ===== 確認事項 =====
export type Question = {
  key: string; // kind|applicant|ref
  kind: "first" | "first_reason" | "obset" | "ob" | "ob_conflict" | "start" | "apply";
  applicantId: string;
  name: string;
  day: string | null;
  title: string;
  lines: string[];
  input: "choice" | "date" | "text";
  options?: readonly string[];
  fp: string;
  toData: boolean; // 回答をアプリの元データにも反映する
  suggest?: { label: string; value: string }[]; // 日付のワンタップ候補（決めるのは回答する人）
  prev?: { answer: string; note: string | null }; // 元データが変わったので再確認
};
export type Item = { id: string; name: string; date: string | null; src: string; note: string; base?: string | null }; // base：OB結果は一次の日、スタートはOBの日
type Counts = { 応募: Item[]; 有効: Item[]; OB設置: Item[] };
export type Period = {
  range: [string, string];
  apply: Counts;
  media: Record<string, Counts>;
  area: Record<string, Counts>;
  first: Record<string, Item[]>; // 結果 → 人
  firstSet: Item[]; // 確定一次面談設置
  firstDone: Item[]; // 一次面談実施
  ob: Record<string, Item[]>;
  start: Item[];
  fallen: { name: string; gender: string; age: number | null; reason: string }[];
};
export type ReportResult = {
  day: string;
  questions: Question[];
  notes: string[];
  daily: Period;
  month: Period;
  prev: Period;
  dailyText: string;
  monthlyText: string;
  kpi: { label: string; prev: Rate; cur: Rate }[];
  checks: string[]; // 合計の検証
  trace?: string[]; // 確認用：当月の一次通過者のOBの状況
};
type Rate = { num: number; den: number; v: number | null };

const emptyCounts = (): Counts => ({ 応募: [], 有効: [], OB設置: [] });
const emptyPeriod = (range: [string, string]): Period => ({
  range,
  apply: emptyCounts(),
  media: {},
  area: {},
  first: {},
  firstSet: [],
  firstDone: [],
  ob: {},
  start: [],
  fallen: [],
});

// 回答の照合用（元データが変わったら再確認）
const fpOf = (...xs: (string | boolean | null | undefined)[]) => xs.map((x) => String(x ?? "")).join("|");

export function buildReport(rows: ReportRow[], hist: Hist[], answers: Answer[], s: ReportSettings, day: string, now = new Date(), tt: TTFirst[] = [], polish: Record<string, string> = {}, ttOb: TTOb[] | null = null, ttStart: TTStart[] | null = null, sheetApplies: SheetApply[] | null = null): ReportResult {
  const today = jstDay(now);
  const mRange: [string, string] = [monthStart(day), day];
  const pRange = prevMonthRange(day);
  const wide: [string, string] = [pRange[0], day]; // 確認事項を出す範囲（先月1日〜対象日）
  const periods = { daily: emptyPeriod([day, day]), month: emptyPeriod(mRange), prev: emptyPeriod(pRange) };
  const questions: Question[] = [];
  const notes: string[] = [];
  const ans = new Map(answers.map((a) => [`${a.kind}|${a.applicant_id}|${a.ref}`, a]));

  // OB設置日：アプリで「応募」から先へ進めた日（最初の記録が「応募」より先なら、登録した時点で進んでいたので使わない）
  const byApp = new Map<string, Hist[]>();
  for (const h of hist) (byApp.get(h.applicant_id) ?? byApp.set(h.applicant_id, []).get(h.applicant_id)!).push(h);
  const imported = new Set(rows.filter((r) => jstDay(new Date(r.created_at)) === IMPORT_DAY).map((r) => r.id));
  // スプシ → アプリの一括反映で一斉に進んだ記録（10分の間に5人以上が「応募」から進んだ）は、一次通過を押した日として使わない
  const bulk = new Set<string>();
  {
    const cnt = new Map<string, number>();
    const key = (h: Hist) => `${h.changed_at.slice(0, 15)}`; // 10分単位
    for (const hs of byApp.values()) {
      const s0 = hs.slice().sort((a, b) => a.changed_at.localeCompare(b.changed_at));
      const up = s0[0]?.stage === "応募" ? s0.find((h) => h.stage !== "応募") : undefined;
      if (up) cnt.set(key(up), (cnt.get(key(up)) ?? 0) + 1);
    }
    for (const [k, n] of cnt) if (n >= 5) bulk.add(k);
  }
  const histSet = (id: string): string | null => {
    const hs = (byApp.get(id) ?? []).slice().sort((a, b) => a.changed_at.localeCompare(b.changed_at));
    if (!hs.length || hs[0].stage !== "応募") return null;
    const up = hs.find((h) => h.stage !== "応募");
    if (up && bulk.has(up.changed_at.slice(0, 15))) return null;
    const d = up ? jstDay(new Date(up.changed_at)) : null;
    // 12/6の一括登録で入った人の記録（その日に一斉に一次通過になっている）は設置日に使わない
    if (d === IMPORT_DAY && imported.has(id)) return null;
    return d;
  };
  const histStart = (id: string): string | null => {
    const hs = (byApp.get(id) ?? []).slice().sort((a, b) => a.changed_at.localeCompare(b.changed_at));
    if (hs.length && hs[0].stage === "スタート") return null;
    const st = hs.find((h) => h.stage === "スタート");
    return st ? jstDay(new Date(st.changed_at)) : null;
  };

  // 回答があれば使う。元データが変わっていたら再確認（前の回答を見せる）
  const ask = (q: Omit<Question, "key" | "prev">): string | null => {
    if (q.applicantId.startsWith("sheet:")) return null; // スプシだけの人には確認を出さない
    const key = `${q.kind}|${q.applicantId}|${q.day ?? ""}`;
    const a = ans.get(key);
    // 一次面談結果は日付ごとに1回答えれば十分（アプリの記録が後から変わっても聞き直さない）
    if (a && (a.fp === q.fp || q.kind === "first")) return a.answer;
    questions.push({ ...q, key, prev: a ? { answer: a.answer, note: a.note } : undefined });
    return null;
  };

  const add = (p: Period, list: keyof Counts, it: Item, media: string, area: string) => {
    p.apply[list].push(it);
    ((p.media[media] ??= emptyCounts())[list] as Item[]).push(it);
    ((p.area[area] ??= emptyCounts())[list] as Item[]).push(it);
  };
  const each = (d: string | null, fn: (p: Period) => void) => {
    for (const p of Object.values(periods)) if (inRange(d, p.range)) fn(p);
  };

  const trace: string[] = [];
  const obDayBy = new Map<string, string | null>(); // スタートの「過去月OB」判定用
  const obBy = new Map<string, TTOb[]>();
  for (const e of ttOb ?? []) if (e.id) obBy.set(e.id, [...(obBy.get(e.id) ?? []), e]);
  const ttBy = new Map<string, TTFirst[]>();
  for (const e of tt) if (e.id) ttBy.set(e.id, [...(ttBy.get(e.id) ?? []), e]);
  const countFirst = (d: string, res: string, it: Item, noShow = false) =>
    each(d, (p) => {
      (p.first[res] ??= []).push(it);
      if (res !== "リスケ") p.firstSet.push(it);
      // 入室なしで見送った「落ち」は面談をしていないので実施人数に入れない
      if (["通過", "落ち", "未決"].includes(res) && !noShow) p.firstDone.push(it);
    });

  // --- 応募・有効応募：応募管理スプシの行（応募日）で数える ---
  for (const a of sheetApplies ?? []) {
    if (s.companies && !s.companies.includes(companyOf("Antrace"))) break;
    const media = sourceOf(a.source);
    const loc = (a.area ?? "").trim();
    const area = loc === "東京" || loc === "大阪" ? loc : s.areaMap[loc] ?? "不明";
    const age = ageOf(a.age);
    const it: Item = { id: a.id.startsWith("sheet:") ? "" : a.id, name: a.name, date: a.day, src: media, note: `応募日 ${a.day}（応募管理スプシ）` };
    each(a.day, (p) => {
      add(p, "応募", it, media, area);
      if (!a.out && (s.ageMax == null || age == null || age <= s.ageMax))
        add(p, "有効", { ...it, note: `応募日 ${a.day}${age == null ? "・年齢不明" : `・${age}歳`}（応募管理スプシ）` }, media, area);
    });
  }

  // 応募管理スプシが読めたときは、STが〇の人だけ通過（OB設置）に数える
  const passOk = (r: ReportRow) => !sheetApplies || !!r.apply_pass;
  const diffs: string[] = []; // 一次結果がスプシとアプリで違う人
  const nowHmAll = new Date(+now + JST).toISOString().slice(11, 16);
  for (const r of rows) {
    if (s.companies && !s.companies.includes(companyOf(r.company))) continue;
    const ref = jstDay(new Date(r.created_at));
    const name = r.name_kanji || r.name_kana || "（名前なし）";
    const media = sourceOf(r.source);
    const loc = (r.location ?? "").trim();
    const area = loc === "東京" || loc === "大阪" ? loc : s.areaMap[loc] ?? "不明";
    const age = ageOf(r.age);
    const outOfScope = r.dropout_reason === "対象外";
    const effective = !outOfScope && (s.ageMax == null || age == null || age <= s.ageMax);
    const item = (date: string | null, note: string): Item => ({ id: r.id, name, date, src: media, note });

    // --- 応募（応募日で数える） ---
    let applyDay = parseDay(r.apply_date, ref);
    // 12/6の一括登録（スプシからの移行）で応募日がわからない人は、確認せず応募に数えない
    if (!applyDay && !sheetApplies && inRange(ref, wide) && ref !== IMPORT_DAY) {
      const a = ask({
        kind: "apply", applicantId: r.id, name, day: ref, title: "応募日",
        lines: [`登録日 ${md(ref)}`, "応募日が入っていません。応募日を選んでください。"],
        input: "date", fp: fpOf(r.apply_date), toData: true,
      });
      applyDay = a;
    }
    // スプシにだけいる人（アプリに登録されていない）は応募に数えない（TimeTreeとの照合にだけ使う）
    // 応募管理スプシが読めたときは、応募・有効はスプシの行だけで数える（下でまとめて）
    if (!r.sheet && !sheetApplies) each(applyDay, (p) => {
      add(p, "応募", item(applyDay, `応募日 ${applyDay}`), media, area);
      if (effective) add(p, "有効", item(applyDay, `応募日 ${applyDay}${age == null ? "・年齢不明" : `・${age}歳`}`), media, area);
    });

    // --- 一次面談（TimeTreeの「電話」予定があればそれで数える。なければアプリの一次の日時） ---
    const flagRes: string | null = r.sheet_first ? r.sheet_first : r.pass_first
      ? "通過"
      : !r.active && /辞退/.test(r.dropout_reason ?? "")
        ? "辞退"
        : !r.active && outOfScope
          ? "集計対象外"
          : !r.active && r.end_type === "不採用"
            ? "落ち"
            : r.active && r.hold_since
              ? "未決"
              : null;
    const nowHm = new Date(+now + JST).toISOString().slice(11, 16);
    const evs: { day: string; time: string; res: string | null; src: string }[] = sheetApplies
      ? []
      : (ttBy.get(r.id) ?? []).map((e) => ({ day: e.day, time: e.time, res: e.res, src: `TimeTree「${e.title}」` }));
    if (sheetApplies) {
      // 一次面談は応募管理スプシで数える：日＝一次面談日、結果＝ST（空欄ならアプリの結果）
      const appRes = r.pass_first ? "通過" : !r.active && /辞退/.test(r.dropout_reason ?? "") ? "辞退" : !r.active && r.end_type === "不採用" ? "落ち" : null;
      const res = r.apply_st_res ?? appRes;
      // STもアプリも結果がない人は一次面談に数えない
      // 一次通過の日（＝OB設置の日）は、アプリで「一次通過」を押した日を優先（スプシの一次面談日が空だと応募日になってしまうため）
      const appPassDay = res === "通過" ? histSet(r.id) : null;
      const fday = appPassDay ?? r.apply_first_day ?? null;
      if (fday && res) {
        evs.push({ day: fday, time: "00:00", res, src: `${r.apply_st_res ? "応募管理スプシ" : "アプリ（スプシのSTは空欄）"}${appPassDay ? "・アプリで一次通過にした日" : ""}` });
        // スプシとアプリで結果が違う人
        if (r.apply_st_res && appRes && r.apply_st_res !== appRes && r.apply_st_res !== "集計対象外" && inRange(fday, wide))
          diffs.push(`${name}（${md(fday)}）スプシ：${r.apply_st_res}／アプリ：${appRes}`);
      }
    }
    // 一次面談の「いつ・何件」はTimeTreeのグレーの予定だけで数える（アプリ・スプシは結果が空欄のときだけ使う）
    if (!evs.length && !ttOb && !sheetApplies) {
      const d = parseDay(r.first_at, ref) ?? parseDay(r.phone_date, ref);
      const v = r.first_at ?? "";
      const time = !isNaN(+new Date(v)) && /^\d{4}-/.test(v) ? new Date(+new Date(v) + JST).toISOString().slice(11, 16) : (/(\d{1,2}):(\d{2})/.exec(v)?.[0].padStart(5, "0") ?? "");
      if (d) evs.push({ day: d, time, res: null, src: "アプリの一次の日時" });
    }
    let passDay: string | null = null; // 一次通過の日＝OB設置の日
    evs.forEach((ev, i) => {
      const last = i === evs.length - 1;
      let res = ev.res ?? (last ? flagRes : null);
      const past = ev.day < today || (ev.day === today && ev.time <= nowHm);
      if (!res && past && inRange(ev.day, wide))
        res = ask({
          kind: "first", applicantId: r.id, name, day: ev.day, title: "一次面談結果",
          lines: [`${md(ev.day)} ${ev.time} 一次面談`, "面談予定はありますが、結果がわかりません。"],
          input: "choice", options: FIRST_OPTIONS, fp: fpOf(ev.day, ev.res), toData: last,
        });
      if (!res || res === "集計対象外") return;
      const noShow = res === "落ち" && /入室な[しい]|入室無し/.test(`${ev.src} ${r.dropout_reason ?? ""}`);
      countFirst(ev.day, res, item(ev.day, `一次 ${ev.day}・${res}${noShow ? "（入室なし）" : ""}（${ev.src}）`), noShow);
      if (res === "通過" && !passDay) passDay = ev.day;
      if (res === "落ち" && ev.day === day) {
        let reason = (r.dropout_reason ?? "").trim();
        if (!reason)
          reason =
            ask({
              kind: "first_reason", applicantId: r.id, name, day: ev.day, title: "一次落ち理由",
              lines: [`${md(ev.day)} 一次落ち`, "落ちた理由が入っていません。"],
              input: "text", fp: fpOf(r.dropout_reason), toData: true,
            }) ?? "";
        periods.daily.fallen.push({ name, gender: genderOf(r.gender), age, reason });
      }
    });
    const firstDay = evs.length ? evs[0].day : null;

    // --- OB設置・OB結果：TimeTreeの二次面談（黄・紫）の予定で数える ---
    let obDay = parseDay(r.second_interview_at, ref);
    const obDay0 = obDay;
    if (ttOb) {
      const obEvs = obBy.get(r.id) ?? [];
      const v = (r.ob_visit ?? "").trim();
      const appRes = ["来社なし", "辞退", "リスケ"].includes(v) ? v : r.hired ? "クローズ" : obMap(r.close_result) ?? obMap(r.ob_result);
      let setDone = false;
      // 一次通過した人は、通過した日にOB設置（OBの予定がまだなくても数える）
      if (passDay && passOk(r)) {
        setDone = true;
        const pd = passDay;
        each(pd, (p) => add(p, "OB設置", item(pd, `一次通過の日 ${pd}`), media, area === "不明" && obEvs[0] ? obEvs[0].area : area));
      }
      obEvs.forEach((ev, i) => {
        const last = i === obEvs.length - 1;
        const past = ev.day < today || (ev.day === today && ev.time <= nowHm);
        let res = ev.res ?? (last && past ? appRes : null);
        // 来社した（スプシ・アプリで来社）けど結果が書いていない人は未決（保留含む）
        if (!res && past && last && (v === "来社" || r.visited)) res = "未決";
        // 結果のない過去のOBは一次通過していない扱い（数えない）
        if (!res && past) return;
        if (res === "集計対象外") return;
        obDay = ev.day;
        if (res && past) each(ev.day, (p) => (p.ob[res!] ??= []).push({ ...item(ev.day, `OB ${ev.day}・${res}（TimeTree「${ev.title}」）`), base: firstDay ?? applyDay }));
      });
      // TimeTreeにOBがある（これからの予定だけ）人で、スプシ・アプリでは来社済みのときだけ
      if (obEvs.length && !obEvs.some((e) => e.day < today && (e.res || e === obEvs[obEvs.length - 1])) && obDay0 && obDay0 < today && (appRes || v === "来社" || r.visited)) {
        const res0 = appRes ?? "未決";
        const od = obDay0;
        each(od, (p) => (p.ob[res0] ??= []).push({ ...item(od, `OB ${od}・${res0}（スプシ・アプリ。TimeTreeに過去のOBの結果なし）`), base: firstDay ?? applyDay }));
      }
      if (passDay && inRange(passDay, mRange))
        trace.push(
          `${name}｜通過 ${passDay}｜OB：${obEvs.map((e) => `${e.day} ${e.res ?? "結果なし"}「${e.title}」`).join(" / ") || "TimeTreeにOBの予定なし"}｜スプシ・アプリ：${[v, r.ob_result, r.close_result].filter(Boolean).join("・") || "なし"}`
        );
      // Wantedly：一次面談がないので、OBの予定が入った人を一次通過・OB設置として数える
      if (!setDone && s.wantedlyObAsFirst && media === "Wantedly" && !firstDay) {
        const ev = obEvs.find((e) => e.res || e.day >= today);
        const sd = ev ? ev.created ?? ev.day : null;
        if (sd)
          each(sd, (p) => {
            add(p, "OB設置", item(sd, `WantedlyのOB ${sd}（一次実施・通過扱い）`), media, area);
            const it = item(sd, `WantedlyのOB設置 ${sd}（一次実施・通過扱い）`);
            (p.first["通過"] ??= []).push(it);
            p.firstSet.push(it);
            p.firstDone.push(it);
          });
      }
    } else {
      // --- OB設置（設置日で数える。一次通過＝設置） ---
      // OBの予定だけで結果も来社記録もない人は、一次通過していない扱い（OB設置に数えない）
      const obHasRecord = !!(r.ob_visit ?? "").trim() || r.visited || r.hired || !!obMap(r.close_result) || !!obMap(r.ob_result);
      const isOb = r.pass_first || (!!obDay && (obHasRecord || obDay >= today));
      if (sheetApplies) {
        // 応募管理スプシ：STが〇の人を、一次面談日にOB設置として数える
        const pd = passDay as string | null;
        if (pd && r.apply_pass) each(pd, (p) => add(p, "OB設置", item(pd, `一次通過 ${pd}（応募管理スプシ）`), media, area));
      } else if (isOb && passOk(r)) {
        let setDay = histSet(r.id);
        let why = "アプリで一次通過にした日";
        // 設置日がわからない人は応募日で数える（確認は出さない）
        if (!setDay && parseDay(r.setup_date, ref)) {
          setDay = parseDay(r.setup_date, ref);
          why = "スプシの設置日";
        }
        if (!setDay && applyDay) {
          setDay = applyDay;
          why = "設置日不明のため応募日";
        }
        each(setDay, (p) => add(p, "OB設置", item(setDay, `${why} ${setDay}`), media, area));
        // Wantedly：OB設置を一次実施・通過として数える（一次の記録がある人は二重に数えない）
        if (s.wantedlyObAsFirst && media === "Wantedly" && !firstDay && setDay)
          each(setDay, (p) => {
            const it = item(setDay, `WantedlyのOB設置 ${setDay}（一次実施・通過扱い）`);
            (p.first["通過"] ??= []).push(it);
            p.firstSet.push(it);
            p.firstDone.push(it);
          });
      }

      // --- OB結果（OBの日で数える） ---
      if (obDay && obDay <= today) {
        const v = (r.ob_visit ?? "").trim();
        const c = obMap(r.close_result), o = obMap(r.ob_result);
        let res: string | null = ["来社なし", "辞退", "リスケ"].includes(v) ? v : r.hired ? "クローズ" : c ?? o;
        const conflict = !["来社なし", "辞退", "リスケ"].includes(v) && c && o && c !== o && !r.hired;
        if (inRange(obDay, wide)) {
          if (conflict)
            res = ask({
              kind: "ob_conflict", applicantId: r.id, name, day: obDay, title: "OB結果の不一致",
              lines: [`${md(obDay)} OB`, `クロ面結果：${r.close_result}`, `OB結果：${r.ob_result}`, "どちらが正しいですか？"],
              input: "choice", options: OB_OPTIONS, fp: fpOf(r.close_result, r.ob_result, r.ob_visit, r.hired), toData: false,
            });
          else if (!res && obDay < today && (v === "来社" || r.visited))
            res = ask({
              kind: "ob", applicantId: r.id, name, day: obDay, title: "OB結果",
              lines: [`${md(obDay)} OB${/zoom/i.test(r.meet_type ?? "") ? "（Zoom）" : ""}`, "来社の記録はありますが、結果が登録されていません。"],
              input: "choice", options: OB_OPTIONS, fp: fpOf(r.ob_visit, r.close_result, r.ob_result, r.hired, r.second_interview_at), toData: false,
            });
        }
        if (res && res !== "集計対象外")
          each(obDay, (p) => (p.ob[res!] ??= []).push({ ...item(obDay, `OB ${obDay}・${res}${/zoom/i.test(r.meet_type ?? "") ? "（Zoom）" : ""}`), base: firstDay ?? applyDay }));
      }
    }

    obDayBy.set(r.id, obDay);
    // --- スタート（実際に始めた日。スタートのチェックが入っている人だけ）。TimeTreeが読めたらそちらで数える ---
    if (r.started && !ttStart) {
      let sd = parseDay(r.start_date, ref) ?? parseDay(r.start_available, ref);
      if (!sd) {
        const hs = histStart(r.id);
        if (hs && inRange(hs, wide))
          sd = ask({
            kind: "start", applicantId: r.id, name, day: null, title: "スタート日",
            lines: ["スタートのチェックはありますが、スタートした日がわかりません。"],
            input: "date", fp: fpOf(r.start_date, r.start_available), toData: true,
          });
      }
      each(sd, (p) => p.start.push({ ...item(sd, `スタート ${sd}`), base: obDay }));
    }
  }

  // TimeTreeの一次面談で、アプリの応募者に一致しなかったもの（名前だけで数える）
  for (const e of tt) {
    if (e.id || !e.res || sheetApplies) continue;
    countFirst(e.day, e.res, { id: "", name: e.name, date: e.day, src: "不明", note: `一次 ${e.day}・${e.res}（TimeTree「${e.title}」・アプリに該当者なし）` });
    if (e.res === "落ち" && e.day === day) periods.daily.fallen.push({ name: e.name, gender: "", age: null, reason: "" });
  }

  // スタート：TimeTreeの「スタート」の予定（1人1回）。OBの日がわからない人は過去月のOBとみなす
  const seenStart = new Set<string>();
  for (const e of ttStart ?? []) {
    if (e.day > today) continue;
    const key = e.id ?? `name:${e.name}`;
    if (seenStart.has(key)) continue;
    seenStart.add(key);
    const ob = e.id ? obDayBy.get(e.id) ?? null : null;
    const nm = e.id ? rows.find((x) => x.id === e.id)?.name_kanji ?? e.name : e.name;
    each(e.day, (p) => p.start.push({ id: e.id ?? "", name: nm, date: e.day, src: "", note: `スタート ${e.day}（TimeTree「${e.title}」${ob ? `・OB ${ob}` : "・OBの日不明"}）`, base: ob ?? "0000-00-00" }));
  }

  // TimeTreeのOBで、アプリの応募者に一致しなかったもの（名前だけで数える）
  const seenOb = new Set<string>();
  if (ttOb)
    for (const e of tt) {
      if (e.id || e.res !== "通過") continue;
      seenOb.add(e.name);
      if (sheetApplies) continue; // 応募管理スプシにいない人は通過に数えない
      each(e.day, (p) => add(p, "OB設置", { id: "", name: e.name, date: e.day, src: "不明", note: `一次通過の日 ${e.day}（TimeTree「${e.title}」・アプリに該当者なし）` }, "不明", "不明"));
    }
  for (const e of ttOb ?? []) {
    if (e.id) continue;
    const past = e.day < today || (e.day === today && e.time <= nowHmAll);
    if (!e.res && past) continue;
    const it = (d: string, note: string): Item => ({ id: "", name: e.name, date: d, src: "不明", note: `${note}（TimeTree「${e.title}」・アプリに該当者なし）` });
    if (e.res && past && e.res !== "集計対象外") each(e.day, (p) => (p.ob[e.res!] ??= []).push({ ...it(e.day, `OB ${e.day}・${e.res}`), base: null }));
  }

  // --- 文章 ---
  const nameOrder = (list: string[]) => list.sort((a, b) => (MEDIA_ORDER.indexOf(a) + 1 || 99) - (MEDIA_ORDER.indexOf(b) + 1 || 99));
  const breakdown = (rec: Record<string, Counts>, order: (k: string[]) => string[]) =>
    order(Object.keys(rec))
      .filter((k) => rec[k].応募.length + rec[k].有効.length + rec[k].OB設置.length > 0)
      .map((k) => `${k}：${rec[k].応募.length} / ${rec[k].有効.length} / ${rec[k].OB設置.length}`);
  const areaOrder = (ks: string[]) => ["東京", "大阪", "不明"].filter((k) => ks.includes(k));
  const resLine = (rec: Record<string, Item[]>, keys: string[], short: Record<string, string> = {}) =>
    keys.filter((k) => rec[k]?.length).map((k) => `${short[k] ?? k}${rec[k].length}`);
  const total = (rec: Record<string, Item[]>, keys: string[]) => keys.reduce((n, k) => n + (rec[k]?.length ?? 0), 0);
  const circled = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";

  const firstKeys = ["通過", "落ち", "辞退", "入室なし・不通", "リスケ", "未決"];
  const firstRec = (p: Period) => ({ ...p.first, "入室なし・不通": [...(p.first["入室なし"] ?? []), ...(p.first["電話不通"] ?? [])] });
  const obLine = (rec: Record<string, Item[]>) => resLine(rec, ["来社なし", "辞退", "アンクロ", "クローズ", "リスケ", "検討", "未決"], { 未決: "未決（保留含む）" }).join(" / ");
  const visitedOf = (rec: Record<string, Item[]>) => VISITED.reduce((n, k) => n + (rec[k]?.length ?? 0), 0);
  const split = (rec: Record<string, Item[]>, from: string, past: boolean) =>
    Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, v.filter((x) => (!!x.base && x.base < from) === past)]));

  const body = (p: Period, daily: boolean) => {
    const L: string[] = [];
    L.push("■ " + (daily ? "応募状況" : "累計応募状況"));
    L.push(`応募${p.apply.応募.length}件 / 有効${p.apply.有効.length}件 / OB設置${p.apply.OB設置.length}件`);
    const a = breakdown(p.area, areaOrder);
    if (a.length) L.push("", "■ 地域別（応募 / 有効 / OB設置）", ...a);
    const m = breakdown(p.media, nameOrder);
    if (m.length) L.push("", daily ? "■ 媒体別（応募 / 有効応募 / OB設置数）" : "■ 媒体別（応募 / 有効 / OB）", ...m);
    const fr = firstRec(p);
    L.push("", `■ 一次面談結果（計${total(fr, firstKeys)}件）`);
    const f = resLine(fr, firstKeys);
    if (f.length) L.push(f.join(" / "));
    if (!daily) {
      L.push(`実施人数：${p.firstDone.length}名`);
      const ns = (p.first["落ち"] ?? []).filter((x) => /（入室なし）/.test(x.note)).length;
      if (ns) L.push(`落ち${p.first["落ち"].length}名のうち、入室なしでの見送り${ns}名は実施人数から除外`);
    }
    if (daily && p.fallen.length) {
      L.push("", "■ 一次落ち詳細");
      p.fallen.forEach((x, i) => {
        const attr = `${x.gender}${x.age != null ? `${x.age}歳` : ""}`;
        const reason = polish[x.reason.trim()] || x.reason; // AIで整えた落ち理由（なければ元の文）
        L.push(`${circled[i] ?? `(${i + 1})`} ${x.name}さん${attr ? `・${attr}` : ""}${reason ? `：${reason}` : ""}`);
      });
    }
    if (daily) {
      L.push("", `■ OB結果（計${total(p.ob, OB_SHOW)}件）`);
      const o = obLine(p.ob);
      if (o) L.push(o);
      L.push(`来社人数：${visitedOf(p.ob)}名`);
    } else {
      const from = p.range[0];
      const cur = split(p.ob, from, false), past = split(p.ob, from, true);
      L.push("", `■ OB結果（${Number(from.slice(5, 7))}月一次面談対象者・計${total(cur, OB_SHOW)}件）`);
      const o = obLine(cur);
      if (o) L.push(o);
      L.push(`来社人数：${visitedOf(cur)}名`);
      const op = obLine(past);
      L.push("", "■ 過去月の一次面談対象者の当月OB結果", op || "なし");
      L.push("", "■ スタート", `当月の実スタート：${p.start.length}名`, `過去月OB実施者：${p.start.filter((x) => !!x.base && x.base < from).length}名`);
    }
    return L;
  };

  const { daily, month, prev } = periods;
  const rate = (num: number, den: number): Rate => ({ num, den, v: den ? (num / den) * 100 : null });
  const kpiOf = (p: Period) => {
    const visited = VISITED.reduce((n, k) => n + (p.ob[k]?.length ?? 0), 0);
    return [
      { label: "面談率", r: rate(p.firstDone.length, p.apply.有効.length) },
      { label: "通過率", r: rate(p.apply.OB設置.length, p.firstSet.length) },
      { label: "来社率", r: rate(visited, p.apply.OB設置.length) },
      { label: "クローズ率", r: rate(p.ob["クローズ"]?.length ?? 0, visited) },
      // 当月にOBをした人のスタートだけ（過去月OBの人は除く）
      { label: "スタート率", r: rate(p.start.filter((x) => !(x.base && x.base < p.range[0])).length, p.ob["クローズ"]?.length ?? 0) },
    ];
  };
  const kp = kpiOf(prev), kc = kpiOf(month);
  const kpi = kc.map((k, i) => ({ label: k.label, prev: kp[i].r, cur: k.r }));
  const pct = (r: Rate) => (r.v == null ? "算出不可" : `${r.v.toFixed(1)}%`);
  const kpiLine = (k: (typeof kpi)[number]) => {
    if (k.prev.v == null || k.cur.v == null) return `${k.label}：${pct(k.prev)} → ${pct(k.cur)}`;
    const d = Math.round((k.cur.v - k.prev.v) * 10) / 10;
    const ds = Math.abs(d).toFixed(1);
    const [icon, diff] = d > 0 ? ["📈", `+${ds}pt↑`] : d < 0 ? ["📉", `-${ds}pt↓`] : ["➡️", "0.0pt→"];
    return `${icon} ${k.label}：${pct(k.prev)} → ${pct(k.cur)}（${diff}）`;
  };

  const dailyText = [`【採用日報｜${md(day)}】`, "", ...body(daily, true)].join("\n");
  const monthlyText = [`【採用月報｜${md(mRange[0])}〜${md(day)}】`, "", ...body(month, false), "", "■ KPI比較（先月全体 → 今月累計）", ...kpi.map(kpiLine)].join("\n");

  // 合計の検証（媒体別・地域別の合計＝全体）
  const checks: string[] = [];
  for (const [label, p] of [["日報", daily], ["月報", month]] as const)
    for (const k of ["応募", "有効", "OB設置"] as const) {
      const sm = Object.values(p.media).reduce((n, c) => n + c[k].length, 0);
      const sa = Object.values(p.area).reduce((n, c) => n + c[k].length, 0);
      if (sm !== p.apply[k].length || sa !== p.apply[k].length) checks.push(`${label}の${k}：全体${p.apply[k].length} / 媒体別${sm} / 地域別${sa} が一致しません`);
    }

  if (diffs.length) notes.push(`一次結果が応募管理スプシとアプリで違う人（スプシの結果で数えています）：${diffs.join("、")}`);
  if (daily.apply.応募.some((x) => x.src === "不明")) notes.push("媒体が入っていない応募があります（媒体別では「不明」に入れています）");
  if (Object.keys(month.area).includes("不明")) notes.push("地域（大阪or東京）が入っていない応募があります（地域別では「不明」に入れています）");

  return { day, questions, notes, daily, month, prev, dailyText, monthlyText, kpi, checks, trace };
}
