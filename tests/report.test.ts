// 日報・月報の集計テスト（本番データは使わない）。実行：npx tsx tests/report.test.ts
import assert from "node:assert/strict";
import { buildReport, DEFAULT_SETTINGS, parseDay, type ReportRow, type Hist, type Answer } from "../lib/report";

let n = 0;
const base = (o: Partial<ReportRow>): ReportRow => ({
  id: `id${++n}`, name_kanji: `人${n}`, name_kana: null, gender: "男", age: "25", phone: null, source: "Indeed", company: "Antrace", location: "東京",
  apply_date: "2026/12/01", created_at: "2026-12-01T01:00:00Z", updated_at: "2026-12-01T01:00:00Z", first_at: null, pass_first: false, visited: false, hired: false,
  started: false, active: true, end_type: null, dropout_reason: null, hold_since: null, second_interview_at: null, ob_visit: null, ob_result: null,
  close_result: null, meet_type: null, start_date: null, start_available: null, ...o,
});
const NOW = new Date("2026-12-12T03:00:00Z"); // 12/12 12:00 JST
const run = (rows: ReportRow[], hist: Hist[] = [], ans: Answer[] = [], s = DEFAULT_SETTINGS, day = "2026-12-11") => buildReport(rows, hist, ans, s, day, NOW);
const t = (name: string, fn: () => void) => {
  fn();
  console.log("✓", name);
};

t("日付の読み取り（年なし・時刻つき・JST）", () => {
  assert.equal(parseDay("12/11(木) 14:00", "2026-12-01"), "2026-12-11");
  assert.equal(parseDay("1/7", "2026-12-20"), "2027-01-07");
  assert.equal(parseDay("2026/01/07", "2026-12-20"), "2026-01-07");
  assert.equal(parseDay("2026-12-10T15:30:00Z", "x"), "2026-12-11"); // JSTでは12/11 0:30
});

t("応募・有効（40歳以上・対象外を除く、年齢不明は有効）", () => {
  const r = run([
    base({ apply_date: "2026/12/11" }),
    base({ apply_date: "2026/12/11", age: "45" }),
    base({ apply_date: "2026/12/11", age: "" }),
    base({ apply_date: "2026/12/11", dropout_reason: "対象外", active: false, end_type: "不採用" }),
    base({ apply_date: "2026/12/10" }),
  ]);
  assert.equal(r.daily.apply.応募.length, 4);
  assert.equal(r.daily.apply.有効.length, 2);
  assert.equal(r.month.apply.応募.length, 5);
  assert.match(r.dailyText, /応募4件 \/ 有効2件 \/ OB設置0件/);
});

t("年齢で分けない設定", () => {
  const r = run([base({ apply_date: "2026/12/11", age: "45" })], [], [], { ...DEFAULT_SETTINGS, ageMax: null });
  assert.equal(r.daily.apply.有効.length, 1);
});

t("会社の除外", () => {
  const r = run([base({ apply_date: "2026/12/11", company: "universe" }), base({ apply_date: "2026/12/11" })], [], [], { ...DEFAULT_SETTINGS, companies: ["Antrace"] });
  assert.equal(r.daily.apply.応募.length, 1);
});

t("媒体別・地域別の合計＝全体", () => {
  const r = run([base({ apply_date: "2026/12/11", source: "indeed" }), base({ apply_date: "2026/12/11", source: "", location: "" }), base({ apply_date: "2026/12/11", source: "バイトル", location: "大阪" })]);
  assert.deepEqual(r.checks, []);
  assert.match(r.dailyText, /Indeed：1 \/ 1 \/ 0/);
  assert.match(r.dailyText, /不明：1 \/ 1 \/ 0/);
});

t("一次結果・落ち詳細・結果未登録は確認事項", () => {
  const a = base({ first_at: "2026-12-11T05:00:00Z", pass_first: true });
  const b = base({ first_at: "2026-12-11T06:00:00Z", active: false, end_type: "不採用", dropout_reason: "勤務日数が合わない", gender: "女", age: "22" });
  const c = base({ first_at: "2026-12-11T07:00:00Z" }); // 結果なし
  const r = run([a, b, c]);
  assert.equal(r.questions.filter((q) => q.kind === "first").length, 1);
  assert.match(r.dailyText, /① 人\d+さん・女性22歳：勤務日数が合わない/);
  assert.equal(r.daily.firstDone.length, 2);
});

t("回答すると確認事項が消え、一次結果はデータが変わっても聞き直さない", () => {
  const c = base({ first_at: "2026-12-11T07:00:00Z" });
  const q = run([c]).questions.find((x) => x.kind === "first")!;
  const ans: Answer = { applicant_id: c.id, kind: "first", ref: "2026-12-11", answer: "入室なし", note: null, fp: q.fp };
  const r = run([c], [], [ans]);
  assert.equal(r.questions.length, 0);
  assert.equal(r.daily.first["入室なし"].length, 1);
  assert.equal(r.daily.firstDone.length, 0); // 入室なしは実施に入れない
  const c2 = { ...c, hold_since: null, end_type: "x" };
  assert.equal(run([c2], [], [ans]).questions.length, 0);
});

t("OB設置：応募から一次通過にした日。前月応募→今月設置", () => {
  const a = base({ apply_date: "2026/11/28", pass_first: true, first_at: "2026-12-02T05:00:00Z" });
  const hist: Hist[] = [
    { applicant_id: a.id, stage: "応募", changed_at: "2026-11-28T01:00:00Z" },
    { applicant_id: a.id, stage: "一次通過", changed_at: "2026-12-02T06:00:00Z" },
  ];
  const r = run([a], hist);
  assert.equal(r.month.apply.OB設置.length, 1);
  assert.equal(r.month.apply.応募.length, 0);
  assert.equal(r.prev.apply.応募.length, 1);
  assert.equal(r.month.media["Indeed"].OB設置.length, 1);
});

t("OB設置日がわからない（登録時から通過）→応募日で数える・確認なし", () => {
  const a = base({ apply_date: "2026/12/05", pass_first: true });
  const r = run([a], [{ applicant_id: a.id, stage: "一次通過", changed_at: "2026-12-06T00:00:00Z" }]);
  assert.equal(r.questions.filter((q) => q.kind === "obset").length, 0);
  assert.equal(r.month.apply.OB設置[0].date, "2026-12-05");
});

t("Wantedly：OB設置を一次実施・通過扱い（一次記録がある人は二重にしない）", () => {
  const a = base({ apply_date: "2026/12/11", source: "Wantedly", second_interview_at: "12/15(火) 14:00" });
  const r = run([a], []);
  assert.equal(r.daily.firstDone.length, 1);
  assert.equal(r.daily.apply.OB設置.length, 1);
});

t("OB結果・来社率・不一致は確認", () => {
  const a = base({ second_interview_at: "12/11(木) 14:00", close_result: "クローズ", hired: true });
  const b = base({ second_interview_at: "12/11(木) 15:00", ob_visit: "来社なし" });
  const c = base({ second_interview_at: "12/11(木) 16:00", close_result: "クローズ", ob_result: "アンクロ" });
  const d = base({ second_interview_at: "12/20(日) 16:00" }); // 未来は数えない
  const r = run([a, b, c, d]);
  assert.equal(r.daily.ob["クローズ"].length, 1);
  assert.equal(r.daily.ob["来社なし"].length, 1);
  assert.equal(r.questions.filter((q) => q.kind === "ob_conflict").length, 1);
  assert.equal(r.questions.filter((q) => q.kind === "ob" && q.applicantId === d.id).length, 0);
});

t("スタート：チェックがある人だけ、スタート日で", () => {
  const a = base({ started: true, start_date: "12/11(木)" });
  const b = base({ started: false, start_date: "12/11(木)" });
  const r = run([a, b]);
  assert.match(r.monthlyText, /当月の実スタート：1名/);
});

t("KPI：分母0は算出不可、100%超えもそのまま、差分", () => {
  const r = run([base({ apply_date: "2026/12/11" })]);
  assert.match(r.monthlyText, /通過率：算出不可 → 算出不可/);
  const a = base({ apply_date: "2026/12/01", source: "学生交流会", second_interview_at: "12/20(日) 10:00" });
  const r2 = run([a, base({ apply_date: "2026/12/01", first_at: "2026-12-03T05:00:00Z", active: false, end_type: "不採用", dropout_reason: "x" })], [
    { applicant_id: a.id, stage: "応募", changed_at: "2026-12-01T00:00:00Z" },
    { applicant_id: a.id, stage: "一次通過", changed_at: "2026-12-02T00:00:00Z" },
  ]);
  const pass = r2.kpi.find((k) => k.label === "通過率")!;
  assert.equal(pass.cur.v, 100); // 直接OB 1 ÷ 一次設置 1
});

t("年またぎ：1/1の月報は先月=12月", () => {
  const r = run([base({ apply_date: "2026/12/31" }), base({ apply_date: "2027/01/01", created_at: "2027-01-01T00:00:00Z" })], [], [], DEFAULT_SETTINGS, "2027-01-01");
  assert.equal(r.month.apply.応募.length, 1);
  assert.equal(r.prev.apply.応募.length, 1);
  assert.match(r.monthlyText, /【採用月報｜1\/1\(金\)〜1\/1\(金\)】/);
});

t("同じデータなら毎回同じ結果", () => {
  const rows = [base({ apply_date: "2026/12/11" }), base({ first_at: "2026-12-11T05:00:00Z", pass_first: true })];
  assert.equal(run(rows).dailyText, run(rows).dailyText);
});
console.log("all passed");

t("TimeTreeの電話予定：件名の結果で一次面談を数える（（仮）は読み込み側で除外）", () => {
  const a = base({ apply_date: "2026/12/05" });
  const b = base({ apply_date: "2026/12/05", dropout_reason: "週2希望" });
  const tt = [
    { id: a.id, name: a.name_kanji, day: "2026-12-11", time: "12:00", at: 1, res: "通過", title: "通過：A電話" },
    { id: b.id, name: b.name_kanji, day: "2026-12-11", time: "13:00", at: 2, res: "落ち", title: "落ち：B電話" },
    { id: null, name: "ナガタムツキ(18)", day: "2026-12-10", time: "13:15", at: 3, res: "入室なし", title: "入室なし:ナガタムツキ(18)電話" },
  ];
  const r = buildReport([a, b], [], [], DEFAULT_SETTINGS, "2026-12-11", NOW, tt);
  assert.equal(r.daily.first["通過"].length, 1);
  assert.equal(r.daily.first["落ち"].length, 1);
  assert.equal(r.month.first["入室なし"].length, 1);
  assert.match(r.dailyText, /一次面談結果（計2件）/);
  assert.match(r.monthlyText, /入室なし・不通1/);
});

t("TimeTreeの二次面談（黄・紫）でOB設置・OB結果を数える（アプリのOBデータは使わない）", () => {
  const a = base({ apply_date: "2026/12/01", pass_first: true, close_result: "クローズ" }); // アプリの値は見ない
  const b = base({ apply_date: "2026/12/02" });
  const c = base({ apply_date: "2026/12/03", pass_first: true }); // TimeTreeにOBなし → OB設置に数えない
  const d = base({ apply_date: "2026/12/03" }); // 過去のOBで結果なし → 数えない
  const ob = [
    { id: a.id, name: a.name_kanji, day: "2026-12-10", time: "14:00", at: 1, res: "アンクロ", area: "東京", title: "アンクロ：A", created: "2026-12-05" },
    { id: b.id, name: b.name_kanji, day: "2026-12-11", time: "15:00", at: 2, res: "来社なし", area: "大阪", title: "来ず：B", created: "2026-12-11" },
    { id: d.id, name: d.name_kanji, day: "2026-12-09", time: "15:00", at: 3, res: null, area: "東京", title: "D", created: "2026-12-04" },
    { id: null, name: "ヤマダタロウ", day: "2026-12-20", time: "15:00", at: 4, res: null, area: "東京", title: "ヤマダタロウ(25)", created: "2026-12-11" },
  ];
  const firsts = [{ id: a.id, name: a.name_kanji, day: "2026-12-05", time: "12:00", at: 0, res: "通過", title: "通過：A電話" }];
  const r = buildReport([a, b, c, d], [], [], DEFAULT_SETTINGS, "2026-12-11", NOW, firsts, {}, ob);
  assert.equal(r.month.apply.OB設置.length, 1); // OB設置＝TimeTreeの一次通過だけ（a）
  assert.equal(r.month.first["通過"].length, 1); // c はスプシ・アプリで通過でも、TimeTreeに一次がないので数えない
  assert.equal(r.month.ob["アンクロ"].length, 1);
  assert.equal(r.month.ob["来社なし"].length, 1);
  assert.equal(r.month.ob["クローズ"], undefined);
  assert.equal(r.questions.length, 0);
});

t("スプシを重ねる：合格者スプシ＞応募スプシ＞アプリ、アプリにいない人は追加", async () => {
  const { mergeSheets } = await import("../lib/report-sheets");
  const a = base({ name_kanji: "山田太郎", name_kana: "ヤマダタロウ", phone: "090-1111-2222", apply_date: "2026/12/01", source: "Airワーク" });
  const b = base({ name_kanji: "佐藤花子", name_kana: "サトウハナコ", apply_date: "2026/12/02" });
  const m = mergeSheets([a, b], {
    apply: [
      ["2026/12/03", "Indeed", "山田 太郎", "ヤマダタロウ", "男性", "25", "09011112222", "落ち", "東京"],
      ["12/05", "バイトル", "鈴木次郎", "スズキジロウ", "男性", "22", "", "", "大阪"],
    ],
    passer: [["2026/12/02", "佐藤 花子", "サトウハナコ", "女性", "24", "スポジョバ", "東京", "実施", "対面", "", "クローズ", "", ""]],
  }, "2026-12-11");
  const A = m.rows.find((r) => r.id === a.id)!, B = m.rows.find((r) => r.id === b.id)!;
  assert.equal(A.source, "Indeed");
  assert.equal(A.apply_date, "2026-12-03");
  assert.equal(A.sheet_first, "落ち");
  assert.equal(B.passer, true);
  assert.equal(B.source, "スポジョバ");
  assert.equal(B.close_result, "クローズ");
  assert.equal(m.added.length, 1);
  const r = buildReport(m.rows, [], [], DEFAULT_SETTINGS, "2026-12-11", NOW, [], {}, []);
  assert.equal(r.month.apply.OB設置.length, 0); // TimeTreeに一次通過がなければOB設置にしない
  assert.equal(r.month.apply.応募.length, 2); // スプシだけの人は応募に数えない
});
