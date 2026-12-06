import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(url, anonKey);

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
  apply_month: string | null;
  apply_id: string | null;
  // メタ
  stage: string;
  active: boolean;
  dropout_reason: string | null;
  end_type: string | null;
  sources: string | null;
  created_at: string;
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
  const d = (s ?? "").replace(/\D/g, "");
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
export const SOURCES = ["バイトル", "エン転職", "Indeed", "type", "スポジョバ", "紹介", "doda", "HP", "Form", "Wantedly", "インスタ", "マッハ", "女の転職", "学生交流会", "Airワーク"];
export const JOBS = ["動画", "SNS", "人材", "WEB", "イベント", "コルセン", "事務", "起業", "不明", "ライバー", "秘書", "企画営業", "スポーツ"];
// 長い表記・旧表記 → プルダウンの表記
const ALIASES: Record<string, string> = {
  airwork: "Airワーク", エアワーク: "Airワーク", wantedlly: "Wantedly",
  コールセンター: "コルセン", webデザイン: "WEB", webデザイナー: "WEB",
};
export const DAYS = ["週1", "週2", "週3", "週4", "週5", "週6", "週7"];
export const OTHER_APPS = ["なし", "あり", "不明"];
export const GENDERS = ["男", "女"];

export type FieldKind = "text" | "number" | "tel" | "email" | "select" | "date" | "datetime" | "textarea";
export type FieldSpec = { key: TextKey; label: string; kind?: FieldKind; options?: readonly string[] };

const F = {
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
  impression: { key: "impression", label: "感想", kind: "textarea" },
  apply_date: { key: "apply_date", label: "応募日", kind: "date" },
  address: { key: "address", label: "住所" },
  email: { key: "email", label: "メール", kind: "email" },
} satisfies Record<string, FieldSpec>;

// 詳細・新規：メイン項目
export const MAIN_FIELDS: FieldSpec[] = [
  F.location, F.name_kanji, F.name_kana, F.age, F.phone, F.residence, F.source, F.desired_job,
  F.days_per_week, F.job, F.other_applications, F.start_available, F.memo,
];
// 詳細・新規：その他の項目
export const OTHER_FIELDS: FieldSpec[] = [
  F.second_interview_at, F.visit_at, F.impression, F.apply_date, F.address, F.email,
];
// 応募管理（スクショ読み取り）
export const ENTRY_FIELDS: FieldSpec[] = [
  F.location, F.apply_date, F.name_kanji, F.name_kana, F.gender, F.age, F.phone, F.residence, F.source,
  F.desired_job, F.days_per_week, F.job, F.other_applications, F.start_available, F.visit_at, F.impression, F.memo,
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
  if (options === OTHER_APPS) {
    if (/なし|無|ない|no/.test(x)) return "なし";
    if (/あり|有|社|yes|\d/.test(x)) return "あり";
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
  return `${fromIsoDate(date)} ${time ?? ""}`.trim();
}
