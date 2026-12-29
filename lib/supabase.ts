import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createBrowserClient } from "@supabase/ssr";
import { DEMO, demoClient, installDemoFetch } from "@/lib/demo";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// 画面（ブラウザ）：ログインした人として読み書き（ログイン情報はクッキーに保存）
// サーバー：管理用の鍵で読み書き（APIはmiddlewareでログイン確認済み）。鍵はブラウザには出ない
// デモ版：ブラウザの中だけの偽のデータ（/api/ もブラウザの中で返す）
if (DEMO) installDemoFetch();
export const supabase: SupabaseClient = DEMO
  ? demoClient()
  : typeof window !== "undefined"
    ? createBrowserClient(url, anonKey)
    : createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY || anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

// 進捗チェック（進んだ順）
export const STEPS = [
  { key: "pass_first", label: "一次通過" },
  { key: "visited", label: "来社" },
  { key: "hired", label: "採用" },
  { key: "pass_notified", label: "合格連絡" },
  { key: "orientation_done", label: "オリテ" },
  { key: "ceo_done", label: "社長面談" },
  { key: "started", label: "スタート" },
] as const;

export type StepKey = (typeof STEPS)[number]["key"];

// ステータス＝一番先まで進んだチェック（未チェックなら「応募」）
export const STAGES = ["応募", ...STEPS.map((s) => s.label)] as const;

export function deriveStage(a: Pick<Applicant, StepKey>): string {
  let stage = "応募";
  for (const s of STEPS) if (a[s.key]) stage = s.label;
  return stage;
}

// OB画面などで来社・OB結果・クロ面結果・合格連絡を変えたとき、採用/不採用・対応中・ステータスも合わせる
// （応募管理・採用管理・詳細ページは同じデータを見るので、ここを合わせれば全タブで同じになる）
const AUTO_END = /^(アンクロ|クロ面辞退|OB辞退|OB×)$/;
export function resultPatch(a: Partial<Applicant>, p: Partial<Applicant>): Partial<Applicant> {
  const n = { ...a, ...p } as Partial<Applicant>;
  const out: Partial<Applicant> = { ...p };
  const close = (n.close_result ?? "").trim();
  const ob = (n.ob_result ?? "").trim();
  const end = (reason: string, type: "不採用" | "脱落") => Object.assign(out, { active: false, end_type: type, dropout_reason: reason });
  if (/クローズ/.test(close) && !/アンクロ/.test(close)) Object.assign(out, { pass_first: true, visited: true, hired: true });
  if (/アンクロ/.test(close)) Object.assign(out, { hired: false });
  if (n.ob_visit === "来社") out.visited = true;
  if (n.pass_contact === "〇") Object.assign(out, { pass_first: true, visited: true, hired: true, pass_notified: true });
  if (/アンクロ/.test(close)) end("アンクロ", "不採用");
  else if (/辞退/.test(close)) end("クロ面辞退", "脱落");
  else if (!close && /[×✕]/.test(ob)) end("OB×", "不採用");
  else if (n.ob_visit === "辞退" && !close) end("OB辞退", "脱落");
  else if (AUTO_END.test(a.dropout_reason ?? "")) Object.assign(out, { active: true, end_type: null, dropout_reason: null }); // 結果を取り消したら戻す
  // チェックを入れたら手前も入れて、ステータスを付け直す
  const f = { ...n, ...out } as Record<string, unknown>;
  const idx = STEPS.reduce((m, s, i) => (f[s.key] ? i : m), -1);
  for (let i = 0; i < idx; i++) if (!f[STEPS[i].key]) (out as Record<string, unknown>)[STEPS[i].key] = f[STEPS[i].key] = true;
  out.stage = deriveStage(f as Pick<Applicant, StepKey>);
  return out;
}

// i 番目をチェック→手前も全部チェック / 外す→その1つだけ外す
export function applyStep<T extends Pick<Applicant, StepKey>>(a: T, index: number, checked: boolean): T {
  const next = { ...a };
  STEPS.forEach((s, i) => {
    if (checked && i <= index) next[s.key] = true;
    if (!checked && i === index) next[s.key] = false;
  });
  return next;
}

export type Applicant = {
  id: string;
  name_kanji: string;
  name_kana: string | null;
  gender: string | null;
  age: string | null;
  phone: string | null;
  address: string | null;
  email: string | null;
  source: string | null;
  desired_job: string | null;
  other_applications: string | null;
  visit_at: string | null;
  impression: string | null;
  apply_date: string | null;
  job: string | null;
  location: string | null;
  staff: string | null;
  days_per_week: string | null;
  start_available: string | null;
  second_interview_at: string | null;
  memo: string | null;
  // 進捗
  pass_first: boolean;
  visited: boolean;
  hired: boolean;
  pass_notified: boolean;
  orientation_done: boolean;
  ceo_done: boolean;
  started: boolean;
  // 旧項目（スプシから取り込んだもの）
  st_raw: string | null;
  phone_date: string | null;
  setup_date: string | null;
  interview_done: string | null;
  meet_type: string | null;
  ob_person: string | null;
  ob_result: string | null;
  close_person: string | null;
  close_result: string | null;
  pass_contact: string | null;
  orientation: string | null;
  pretraining: string | null;
  leader_intro: string | null;
  ceo_meeting: string | null;
  start: string | null;
  residence: string | null;
  assignment: string | null;
  location_pref: string | null;
  resign: string | null;
  ob_ng_reason: string | null; // OB不採用の理由（合格表の「OB不採用理由」）
  position: string | null; // 役職（ビギナー・リーダー・マネージャー・オーナー）
  contract_signed: boolean | null; // 業務委託契約の締結
  apply_month: string | null;
  apply_id: string | null;
  // メタ
  stage: string;
  active: boolean;
  dropout_reason: string | null;
  end_type: string | null;
  hold_since: string | null; // 保留にした日時（null＝保留でない）
  archived_at: string | null; // 応募管理から外した日時（014_archive.sql）
  check_reason: string | null; // 要確認の理由（手動・一括で付ける。null＝なし）
  tt_second: string | null; // TimeTreeに登録した二次面接「uuid|日時」
  // ② 二次面接ヒアリング
  h2_days: string | null;
  h2_start: string | null;
  h2_location: string | null;
  h2_result: string | null;
  h2_direct: string | null;
  h2_parent: string | null;
  h2_money: string | null;
  h2_health: string | null;
  h2_rent: string | null;
  h2_note: string | null;
  // ③ 合格連絡ヒアリング（オリテ日=orientation, 社長面談日=ceo_meeting）
  start_date: string | null;
  thanks: string | null;
  pass_note: string | null;
  // 応募管理
  company: string | null; // 応募先の会社名（Antrace / universe など）
  job_title: string | null; // 求人に書かれている職種名（SMS用）
  current_status: string | null; // 現在（営業事務・無職・大学3年など）
  sources: string | null;
  created_at: string;
  in_call: boolean | null; // 対応中タブに出す
  next_call_at: string | null; // 時節
  call_notified_at: string | null;
  sms_talked: boolean | null;
  first_at: string | null; // 一次の日時
  temp_manual: string | null; // 手で選んだ温度感
  ob_remind_at: string | null; // OB当日の朝のリマインドSMSを送った時刻
  ob_reply: string | null; // 返信あり/返信なし
  ob_visit: string | null; // 来社/来社なし/辞退/リスケ
  // 採用管理カード（016_passer.sql）
  phase: string | null;
  leader_hit: string | null;
  manager_hit: string | null;
  owner_hit: string | null;
  updated_at: string;
};

export type StatusHistory = {
  id: string;
  applicant_id: string;
  stage: string;
  changed_at: string;
};

export type TextKey = {
  [K in keyof Applicant]: Applicant[K] extends string | null ? K : never;
}[keyof Applicant];

export const AREAS = ["大阪", "東京", "地方", "その他", "不明"];

// 旧項目（折りたたみ表示）
export const LEGACY_FIELDS: { key: TextKey; label: string }[] = [
  { key: "staff", label: "担当者" },
  { key: "gender", label: "性別" },
  { key: "st_raw", label: "架電ST" },
  { key: "phone_date", label: "電話日" },
  { key: "setup_date", label: "設置日" },
  { key: "interview_done", label: "実施/未実施" },
  { key: "meet_type", label: "対面/zoom" },
  { key: "ob_person", label: "OB者" },
  { key: "ob_result", label: "OB結果" },
  { key: "close_person", label: "クロ面者" },
  { key: "close_result", label: "クロ面結果" },
  { key: "pass_contact", label: "合格連絡" },
  { key: "orientation", label: "オリテ日" },
  { key: "pretraining", label: "入社前研修" },
  { key: "leader_intro", label: "リーダー紹介" },
  { key: "ceo_meeting", label: "社長面談日" },
  { key: "start", label: "スタート欄" },
  { key: "residence", label: "住まい" },
  { key: "assignment", label: "配属先" },
  { key: "location_pref", label: "勤務地希望" },
  { key: "resign", label: "退社" },
  { key: "apply_month", label: "月" },
  { key: "apply_id", label: "応募ID" },
];

export type EntryData = Partial<Record<TextKey, string>>;

export const normName = (s?: string | null) => (s ?? "").replace(/[\s\u3000]/g, "");
export const normKana = (s?: string | null) =>
  normName(s).replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
export const normPhone = (s?: string | null) => {
  let d = (s ?? "").replace(/\D/g, "");
  // 国番号つき（+81 90-…, 81-70-…）→ 0から始まる国内の番号に
  if (/^81[1-9]/.test(d) && (d.length === 11 || d.length === 12)) d = "0" + d.slice(2);
  return d.length === 10 && /^[789]/.test(d) ? "0" + d : d;
};

// あいまい検索用の or 条件。スペースの有無・ひらがな/カタカナの違いを吸収する
export function searchFilter(q: string): string | null {
  const s = normName(q).replace(/[,()*%\\]/g, "");
  if (!s) return null;
  const fuzzy = (t: string) => `*${[...t].join("*")}*`;
  const kata = normKana(s);
  const hira = kata.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const ors = [
    `name_kanji.ilike.${fuzzy(s)}`,
    `name_kana.ilike.${fuzzy(kata)}`,
    `name_kana.ilike.${fuzzy(hira)}`,
    `name_kanji.ilike.${fuzzy(kata)}`,
    `name_kanji.ilike.${fuzzy(hira)}`,
  ];
  const digits = s.replace(/\D/g, "");
  if (digits.length >= 3) ors.push(`phone.ilike.*${digits}*`);
  return [...new Set(ors)].join(",");
}

// 脱落したフェーズ：最初の未チェックの段階「◯◯前」。全部チェック済みなら「スタート後」
export function dropoutIndex(a: Pick<Applicant, StepKey>): number {
  const i = STEPS.findIndex((s) => !a[s.key]);
  return i === -1 ? STEPS.length : i;
}
// 終わった状態の表示：一次通過前に終わった人は「一次落ち」（辞退なら「一次辞退」）、それ以外は「不採用・採用前」など
export function endText(a: Pick<Applicant, StepKey> & { end_type?: string | null; dropout_reason?: string | null; resign?: string | null }, sep = "・"): string {
  if (a.started && /退社/.test(a.dropout_reason ?? "")) return `退社${a.resign ? sep + a.resign : ""}`; // スタート後に辞めた人
  if (dropoutIndex(a) === 0) return /辞退/.test(a.dropout_reason ?? "") ? "一次辞退" : "一次落ち";
  return `${endLabel(a)}${sep}${dropoutPhase(a)}`;
}
export function dropoutPhase(a: Pick<Applicant, StepKey>): string {
  const i = dropoutIndex(a);
  return i >= STEPS.length ? `${STEPS[STEPS.length - 1].label}後` : `${STEPS[i].label}前`;
}

export const END_TYPES = ["脱落", "不採用"] as const;
export type EndType = (typeof END_TYPES)[number];
export function endLabel(a: { end_type?: string | null }): EndType {
  return a.end_type === "不採用" ? "不採用" : "脱落";
}

// ===== 入力フォームの項目（1列表示・選択式） =====
export const PREFS = "北海道,青森県,岩手県,宮城県,秋田県,山形県,福島県,茨城県,栃木県,群馬県,埼玉県,千葉県,東京都,神奈川県,新潟県,富山県,石川県,福井県,山梨県,長野県,岐阜県,静岡県,愛知県,三重県,滋賀県,京都府,大阪府,兵庫県,奈良県,和歌山県,鳥取県,島根県,岡山県,広島県,山口県,徳島県,香川県,愛媛県,高知県,福岡県,佐賀県,長崎県,熊本県,大分県,宮崎県,鹿児島県,沖縄県,海外".split(",");
// 応募管理スプシ（Antrace）のプルダウンと同じ表記
export const SOURCES = ["バイトル", "エン転職", "Indeed", "type", "スポジョバ", "紹介", "doda", "HP", "Form", "Wantedly", "インスタ", "マッハ", "女の転職", "学生交流会", "Airワーク", "タウンワーク"];
export const JOBS = ["動画", "SNS", "人材", "WEB", "イベント", "コルセン", "事務", "起業", "不明", "ライバー", "秘書", "企画営業", "スポーツ"];
// 長い表記・旧表記 → プルダウンの表記
const ALIASES: Record<string, string> = {
  airwork: "Airワーク", エアワーク: "Airワーク", wantedlly: "Wantedly",
  コールセンター: "コルセン", webデザイン: "WEB", webデザイナー: "WEB",
};
export const DAYS = ["週1", "週2", "週3", "週4", "週5", "週6", "週7"];
export const OTHER_APPS = [...Array.from({ length: 11 }, (_, i) => String(i)), "10以上"]; // 他社応募の数
export const GENDERS = ["男", "女"];
export const COMPANIES = ["Antrace", "universe"];
// 個人で求人を出すスタッフの応募は会社名の前に担当者名を付ける（例「丸山Antrace」）
export const coBase = (c?: string | null): string => (/universe/i.test(c ?? "") ? "universe" : "Antrace");
export const coStaff = (c?: string | null): string => (c ?? "").replace(/antrace|universe/gi, "").trim();
export const ENTRY_AREAS = ["大阪", "東京"];
export const RESULTS = ["クローズ", "アンクロ", "保留", "辞退"];
export const YESNO = ["あり", "なし"];

export type FieldKind = "text" | "number" | "tel" | "email" | "select" | "date" | "datetime" | "textarea" | "orite" | "leaders";
export type FieldSpec = { key: TextKey; label: string; kind?: FieldKind; options?: readonly string[] };

const F = {
  company: { key: "company", label: "応募先の会社", kind: "select", options: COMPANIES },
  location: { key: "location", label: "大阪or東京", kind: "select", options: AREAS },
  name_kanji: { key: "name_kanji", label: "名前" },
  name_kana: { key: "name_kana", label: "カナ" },
  gender: { key: "gender", label: "性別", kind: "select", options: GENDERS },
  age: { key: "age", label: "年齢", kind: "number" },
  phone: { key: "phone", label: "電話番号", kind: "tel" },
  residence: { key: "residence", label: "住まい", kind: "select", options: PREFS },
  source: { key: "source", label: "応募媒体", kind: "select", options: SOURCES },
  desired_job: { key: "desired_job", label: "希望職種", kind: "select", options: JOBS },
  days_per_week: { key: "days_per_week", label: "週の勤務日数", kind: "select", options: DAYS },
  job: { key: "job", label: "職歴" },
  other_applications: { key: "other_applications", label: "他社応募", kind: "select", options: OTHER_APPS },
  start_available: { key: "start_available", label: "スタート可能日", kind: "date" },
  memo: { key: "memo", label: "メモ", kind: "textarea" },
  visit_at: { key: "visit_at", label: "来社日時", kind: "datetime" },
  second_interview_at: { key: "second_interview_at", label: "二次面接日時", kind: "datetime" },
  apply_date: { key: "apply_date", label: "応募日", kind: "date" },
  address: { key: "address", label: "住所", kind: "textarea" },
  email: { key: "email", label: "メール", kind: "email" },
  job_title: { key: "job_title", label: "応募職種" },
  current_status: { key: "current_status", label: "現職" },
} satisfies Record<string, FieldSpec>;

// ① 一次面談ヒアリング（詳細・新規）
export const MAIN_FIELDS: FieldSpec[] = [
  F.company, F.location, F.name_kanji, F.name_kana, F.gender, F.age, F.phone, F.email, F.address, F.source, F.job_title,
  F.days_per_week, F.job, F.current_status, F.other_applications, F.start_available, F.second_interview_at, { ...F.memo, label: "その他" },
];
// ② 二次面接ヒアリング
export const H2_FIELDS: FieldSpec[] = [
  { key: "h2_days", label: "勤務日数", kind: "select", options: DAYS },
  { key: "h2_start", label: "希望スタート日", kind: "date" },
  { key: "h2_location", label: "希望勤務地", kind: "select", options: AREAS },
  { key: "h2_result", label: "結果", kind: "select", options: RESULTS },
  { key: "h2_direct", label: "ダイレクト" },
  { key: "h2_parent", label: "親反対", kind: "select", options: YESNO },
  { key: "h2_money", label: "金ネガ" },
  { key: "h2_health", label: "健康確認" },
  { key: "h2_rent", label: "家賃補助", kind: "select", options: YESNO },
  { key: "h2_note", label: "その他", kind: "textarea" },
];
// ③ 合格連絡ヒアリング
export const H3_FIELDS: FieldSpec[] = [
  { key: "start_date", label: "スタート日", kind: "date" },
  { key: "orientation", label: "オリテ日", kind: "orite" },
  { key: "ceo_meeting", label: "社長面談日", kind: "date" },
  { key: "thanks", label: "感謝", kind: "select", options: YESNO },
  { key: "pass_note", label: "その他", kind: "textarea" },
];
// ④ 合格後（合格者スプシと連動。スプシの見出し名 → アプリの項目）
export const PHASES = ["スタート", "合格連絡不通", "オリテ前辞退", "オリテ後辞退", "入社前後辞退"];
// 配属先拠点（合格者スプシで使われてきた表記）
export const BASES = ["ASP", "CRTM", "ベルクリック", "Calls", "すまえる", "ClassLab", "Road", "Delight", "地域創生", "ライバー"];
export const PASSER_FIELDS: (FieldSpec & { sheet: string })[] = [
  { key: "orientation", label: "オリテ予定日", kind: "orite", sheet: "オリテ予定日" },
  { key: "pretraining", label: "入社前研修日", kind: "date", sheet: "入社前研修日" },
  { key: "leader_intro", label: "リーダー紹介", kind: "leaders", sheet: "リーダー紹介日" },
  { key: "ceo_meeting", label: "社長面談予定日", kind: "date", sheet: "社長面談予定日" },
  { key: "start_date", label: "スタート予定日", kind: "date", sheet: "スタート予定日" },
  { key: "phase", label: "フェーズ", kind: "select", options: PHASES, sheet: "フェーズ" },
  { key: "h2_days", label: "勤務日数", kind: "select", options: DAYS, sheet: "勤務日数" },
  { key: "h2_location", label: "勤務地希望", kind: "select", options: AREAS, sheet: "勤務地希望" },
  { key: "assignment", label: "配属先拠点", kind: "select", options: BASES, sheet: "配属先拠点" },
  { key: "ob_ng_reason", label: "OB不採用理由", kind: "textarea", sheet: "OB不採用理由" },
  { key: "resign", label: "退社日", kind: "date", sheet: "退社" },
  { key: "address", label: "住所", kind: "textarea", sheet: "住所" },
  { key: "leader_hit", label: "リーダーヒット", kind: "select", options: ["〇"], sheet: "リーダーヒット" },
  { key: "manager_hit", label: "マネージャーヒット", kind: "select", options: ["〇"], sheet: "マネージャーヒット" },
  { key: "owner_hit", label: "オーナーヒット", kind: "select", options: ["〇"], sheet: "オーナーヒット" },
];
// 二次面接のヒアリング内容（②の項目をまとめた文）
export function h2Summary(a: Partial<Applicant>): string {
  return H2_FIELDS.filter((f) => f.key !== "h2_days" && f.key !== "h2_location")
    .map((f) => [f.label, (a[f.key] as string | null | undefined)?.trim()] as const)
    .filter(([, v]) => v)
    .map(([l, v]) => `${l}:${v}`)
    .join(" / ");
}
// 保存した項目 → 合格者スプシに書く値（見出し名ごと）。日付は YYYY-MM-DD
export function passerSheetValues(a: Partial<Applicant>, keys: string[]): { values: Record<string, string>; dates: string[] } {
  const values: Record<string, string> = {};
  const dates: string[] = [];
  for (const f of PASSER_FIELDS) {
    if (!keys.includes(f.key)) continue;
    const v = (a[f.key] as string | null | undefined) ?? "";
    if (f.kind === "date") {
      dates.push(f.sheet);
      values[f.sheet] = toIsoDate(v) || v;
    } else values[f.sheet] = v;
  }
  if (keys.includes("second_interview_at")) {
    // 合格表の「二次面接日」（日報はこの日でOB結果を数える）
    dates.push("二次面接日");
    values["二次面接日"] = toIsoDate(secondAt(a)) || "";
  }
  if (keys.includes("job_title") || keys.includes("desired_job")) values["業種"] = a.job_title || a.desired_job || "";
  if (keys.some((k) => H2_FIELDS.some((f) => f.key === k && k !== "h2_days" && k !== "h2_location"))) values["二次面接のヒアリング内容"] = h2Summary(a);
  return { values, dates };
}

// その他の項目
export const OTHER_FIELDS: FieldSpec[] = [F.apply_date];
// 応募管理（スクショ読み取り）
export const ENTRY_FIELDS: FieldSpec[] = [
  { ...F.location, options: ENTRY_AREAS }, F.apply_date, F.name_kanji, F.name_kana, F.gender, F.age, F.phone,
  { ...F.email, label: "メールアドレス" }, F.address, F.source, F.job_title,
  F.days_per_week, F.job, F.current_status, F.other_applications, F.start_available, F.memo,
];

// 表記ゆれを選択肢に寄せる（合わなければそのまま返す）
export function fitOption(v: string | null | undefined, options: readonly string[]): string {
  const raw = (v ?? "").trim();
  if (!raw) return "";
  const n = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s/g, "");
  const x = n(raw);
  if (options === DAYS) {
    const d = x.match(/\d/);
    return d ? `週${d[0]}` : raw;
  }
  if (options === YESNO) {
    if (/なし|無|ない|特に|no|✕|×/.test(x)) return "なし";
    if (/あり|有|ある|yes|〇|○/.test(x)) return "あり";
  }
  if (options === OTHER_APPS) {
    if (/以上|超|多数/.test(x) && /\d/.test(x) && Number(x.match(/\d+/)![0]) >= 10) return "10以上";
    const d = x.match(/\d+/);
    if (d) return Number(d[0]) > 10 ? "10以上" : String(Number(d[0]));
    if (/なし|無|ない|no|ゼロ/.test(x)) return "0";
  }
  const alias = Object.entries(ALIASES).find(([k]) => x.startsWith(n(k)));
  if (alias && options.includes(alias[1])) return alias[1];
  const base = (o: string) => n(o).replace(/[都府県]$/, "");
  return (
    options.find((o) => n(o) === x) ||
    options.find((o) => x.startsWith(n(o)) || x.startsWith(base(o)) && base(o).length >= 2) ||
    options.find((o) => n(o).length >= 2 && x.includes(n(o))) ||
    raw
  );
}

// 「12/7(月)」「12/7」⇔ 2026-12-07。年がなければ今日から近い年
const WD = "日月火水木金土";
function guessYear(m: number, d: number): number {
  const now = new Date();
  let y = now.getFullYear();
  const t = new Date(y, m - 1, d).getTime() - now.getTime();
  if (t > 1000 * 60 * 60 * 24 * 200) y -= 1;
  else if (t < -1000 * 60 * 60 * 24 * 160) y += 1;
  return y;
}
export function toIsoDate(v?: string | null): string {
  const m = (v ?? "").normalize("NFKC").match(/(?:(\d{4})[\/\-年])?(\d{1,2})[\/\-月](\d{1,2})/);
  if (!m) return "";
  const mo = +m[2], d = +m[3];
  const y = m[1] ? +m[1] : guessYear(mo, d);
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
// 「12/7」「2026-12-07」→ 2026/12/07（応募日・スプシ用。必ず年を入れる）
export const toYmd = (v?: string | null): string => toIsoDate(v).replace(/-/g, "/");
// 今日（日本時間）の 2026/12/07
export const todayYmd = (): string => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, "/");
export function fromIsoDate(iso: string, weekday = true): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const w = WD[new Date(y, m - 1, d).getDay()];
  return weekday ? `${m}/${d}(${w})` : `${m}/${d}`;
}
export function toIsoDateTime(v?: string | null): string {
  const date = toIsoDate(v);
  if (!date) return "";
  const t = (v ?? "").normalize("NFKC").match(/(\d{1,2}):(\d{2})/);
  return `${date}T${t ? t[1].padStart(2, "0") + ":" + t[2] : "10:00"}`;
}
export function fromIsoDateTime(iso: string): string {
  if (!iso) return "";
  const [date, time] = iso.split("T");
  return `${date.slice(0, 4)}/${fromIsoDate(date)} ${time ?? ""}`.trim(); // 年も残す（2026/12/7(月) 14:00）
}
// 二次面接日時を年つきにする（「12/23(火) 10:00」→「2025/12/23(火) 10:00」）。表示・計算はこれを使う
// 年がない昔のデータは応募日から決める：曜日があれば曜日が合う年、なければ応募日と同じ年。
// 応募日より前になるときは、応募から4か月以内なら翌年（年またぎ）、それ以上空くなら前の応募の面接とみて同じ年のまま
export function secondAt(a: { second_interview_at?: string | null; apply_date?: string | null }): string | null {
  const raw = a.second_interview_at ?? null;
  const m = (raw ?? "").normalize("NFKC").match(/^\s*(\d{1,2})[\/月](\d{1,2})日?(?:\(([日月火水木金土])\))?(.*)$/);
  const ap = toIsoDate(a.apply_date);
  if (!raw || !m || !ap) return raw;
  const mo = +m[1], d = +m[2], base = +ap.slice(0, 4);
  const day = (y: number) => Date.UTC(y, mo - 1, d);
  const from = +new Date(ap), near = 120 * 864e5;
  let y = day(base) < from && day(base + 1) - from <= near ? base + 1 : base;
  if (m[3]) {
    const hit = [base, base + 1, base - 1].filter((c) => WD[new Date(day(c)).getUTCDay()] === m[3] && Math.abs(day(c) - from) <= 366 * 864e5);
    if (hit.length && !hit.includes(y)) y = hit[0];
  }
  const iso = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return `${y}/${fromIsoDate(iso)}${m[4].trimEnd() ? " " + m[4].trim() : ""}`;
}

// ===== 保留 =====
export const HOLD_DAYS = 30;
export function holdDays(a: Pick<Applicant, "hold_since">): number {
  if (!a.hold_since) return 0;
  return Math.floor((Date.now() - new Date(a.hold_since).getTime()) / 86400000);
}
export const isHold = (a: Pick<Applicant, "hold_since" | "active">) => a.active && !!a.hold_since;
export const needsCheck = (a: Pick<Applicant, "hold_since" | "active"> & { check_reason?: string | null }) =>
  a.active && (!!a.check_reason || (isHold(a) && holdDays(a) >= HOLD_DAYS));

// ===== 来社から1ヶ月止まっている人を自動で脱落に =====
// 過去の日付として解釈（未来すぎるなら前年）
export function pastDate(v?: string | null): Date | null {
  const m = (v ?? "").normalize("NFKC").match(/(?:(\d{4})[\/\-年])?(?<!\d)(1[0-2]|0?[1-9])[\/月]([0-3]?\d)(?!\d)/);
  if (!m) return null;
  const now = new Date();
  const y = m[1] ? +m[1] : now.getFullYear();
  const d = new Date(y, +m[2] - 1, +m[3]);
  if (isNaN(d.getTime()) || d.getMonth() !== +m[2] - 1) return null;
  if (!m[1] && d.getTime() - now.getTime() > 60 * 86400000) d.setFullYear(y - 1);
  return d;
}
export const AUTO_DROP_REASON = "来社から1ヶ月経過（自動）";
export async function autoDropStale(): Promise<number> {
  const { data, error } = await supabase
    .from("applicants")
    .select("id,visit_at,second_interview_at,dropout_reason")
    .eq("active", true)
    .eq("visited", true)
    .eq("hired", false)
    .is("hold_since", null)
    .limit(5000);
  if (error || !data) return 0;
  const limit = Date.now() - 30 * 86400000;
  const stale = data.filter((r) => {
    const d = pastDate(r.visit_at) ?? pastDate(r.second_interview_at);
    return d && d.getTime() < limit;
  });
  if (!stale.length) return 0;
  const noReason = stale.filter((r) => !r.dropout_reason).map((r) => r.id);
  const withReason = stale.filter((r) => r.dropout_reason).map((r) => r.id);
  for (let i = 0; i < noReason.length; i += 200)
    await supabase
      .from("applicants")
      .update({ active: false, end_type: "脱落", dropout_reason: AUTO_DROP_REASON })
      .in("id", noReason.slice(i, i + 200));
  for (let i = 0; i < withReason.length; i += 200)
    await supabase.from("applicants").update({ active: false, end_type: "脱落" }).in("id", withReason.slice(i, i + 200));
  return stale.length;
}

// 大阪＝紫、東京＝黄色（行の背景とドット）
export function areaRow(location?: string | null): string {
  if (location === "大阪") return "bg-ios-purple/[0.13] dark:bg-ios-purple/[0.16]";
  if (location === "東京") return "bg-ios-yellow/[0.2] dark:bg-ios-yellow/[0.09]";
  return "";
}
export function areaDot(location?: string | null): string {
  if (location === "大阪") return "bg-ios-purple";
  if (location === "東京") return "bg-ios-yellow";
  return "bg-label3/50";
}

// 応募職種は1つにまとめる：画面では求人の職種名（job_title）を見せ、
// スプシ・一覧用の短い表記（desired_job：動画・SNSなど）は自動で作る
// 住所も1つにまとめる：画面は詳しい住所（address）、都道府県（residence：スプシの「住まい」・重複チェック用）は自動
export function prefOf(addr?: string | null): string {
  const x = (addr ?? "").normalize("NFKC").replace(/\s/g, "");
  return PREFS.find((p) => x.startsWith(p)) ?? PREFS.find((p) => p !== "北海道" && x.startsWith(p.slice(0, -1))) ?? "";
}
export function getField(o: Partial<Record<string, unknown>>, k: TextKey): string | null {
  const v = k === "job_title" ? (o.job_title ?? o.desired_job) : k === "address" ? (o.address ?? (prefOf(o.residence as string) ? o.residence : null)) : o[k];
  return (v as string | null | undefined) ?? null;
}
// スプシ「職」用の短い表記。音楽の編集など、省略すると別の職と区別できないものは求人の職種名のまま
export function jobShort(v: string | null | undefined): string {
  const t = (v ?? "").trim();
  return /音楽/.test(t) ? t : fitOption(t, JOBS);
}
export function fieldPatch(k: TextKey, v: string): Partial<Record<TextKey, string | null>> {
  if (k === "job_title") return { job_title: v, desired_job: jobShort(v) || null };
  if (k === "address") return { address: v, residence: prefOf(v) || v || null };
  return { [k]: v };
}

// スタート予定日（採用後の人だけ）。TimeTreeの「スタート」予定から入る
export function startInfo(a: Pick<Applicant, "start_available" | "hired" | "started" | "active">): {
  date: string;
  days: number;
  started: boolean;
} | null {
  if (!a.hired && !a.started) return null;
  const iso = toIsoDate(a.start_available);
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const now = new Date();
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
  return { date: fromIsoDate(iso), days, started: !!a.started };
}
