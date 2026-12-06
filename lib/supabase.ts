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

// 基本情報（入力順）
export const BASIC_FIELDS: { key: TextKey; label: string; type?: string; placeholder?: string }[] = [
  { key: "name_kanji", label: "名前（漢字）" },
  { key: "name_kana", label: "名前（カタカナ）" },
  { key: "age", label: "年齢", type: "number" },
  { key: "phone", label: "電話番号", type: "tel" },
  { key: "address", label: "住所" },
  { key: "email", label: "メールアドレス", type: "email" },
  { key: "source", label: "応募媒体" },
  { key: "desired_job", label: "希望職種" },
  { key: "days_per_week", label: "週の勤務日数", placeholder: "例: 週5" },
  { key: "job", label: "お仕事" },
  { key: "start_available", label: "スタート予定日", placeholder: "例: 1/5" },
  { key: "second_interview_at", label: "二次面接日時", placeholder: "例: 12/3 14:00" },
  { key: "apply_date", label: "応募日" },
  { key: "residence", label: "住まい" },
  { key: "other_applications", label: "他社応募" },
  { key: "visit_at", label: "来社日時" },
  { key: "impression", label: "感想" },
];

export const AREAS = ["大阪", "東京"];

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

// 応募管理（スクショ読み取り）の項目
export const ENTRY_FIELDS: { key: TextKey; label: string; type?: string; multiline?: boolean }[] = [
  { key: "name_kanji", label: "名前（漢字）" },
  { key: "name_kana", label: "名前（カナ）" },
  { key: "gender", label: "性別" },
  { key: "age", label: "年齢", type: "number" },
  { key: "phone", label: "電話番号", type: "tel" },
  { key: "residence", label: "住まい" },
  { key: "source", label: "応募媒体" },
  { key: "desired_job", label: "希望職種" },
  { key: "days_per_week", label: "週の勤務日数" },
  { key: "job", label: "お仕事" },
  { key: "other_applications", label: "他社応募" },
  { key: "start_available", label: "スタート可能日" },
  { key: "visit_at", label: "来社日時" },
  { key: "impression", label: "感想", multiline: true },
  { key: "memo", label: "メモ", multiline: true },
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
