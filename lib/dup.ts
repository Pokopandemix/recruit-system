// 重複チェック（アプリ内）と「同じ人か」の判定。画面とサーバーの両方で使う
import { supabase, normName, normKana, normPhone, endLabel, type Applicant, type EntryData } from "@/lib/supabase";

export type Hit = {
  where: "アプリ" | "応募管理スプシ";
  id?: string;
  row?: number;
  name: string;
  phone?: string;
  info?: string;
  matches: string[];
  reds?: string[];
  passed?: boolean; // アプリの人：一次通過済み
  created_at?: string;
};

export async function findInApp(f: EntryData): Promise<Hit[]> {
  const ors: string[] = [];
  const phone = normPhone(f.phone);
  if (phone) ors.push(`phone.eq.${phone}`);
  const n = normName(f.name_kanji);
  if (n) ors.push(`name_kanji.ilike.*${[...n].join("*")}*`);
  const k = normKana(f.name_kana);
  if (k) {
    ors.push(`name_kana.ilike.*${[...k].join("*")}*`);
    const hira = k.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
    ors.push(`name_kana.ilike.*${[...hira].join("*")}*`);
  }
  if (!ors.length) return [];
  const { data } = await supabase
    .from("applicants")
    .select("id,name_kanji,name_kana,phone,age,residence,stage,active,end_type,source,apply_date,pass_first,created_at")
    .or(ors.join(","))
    .limit(30);
  return ((data ?? []) as Applicant[])
    .map((a) => {
      const m: string[] = [];
      if (phone && normPhone(a.phone) === phone) m.push("電話");
      if (n && normName(a.name_kanji) === n) m.push("名前");
      if (k && normKana(a.name_kana) === k) m.push("カナ");
      if (m.length && f.age && a.age === f.age) m.push("年齢");
      if (m.length && f.residence && a.residence && normName(a.residence) === normName(f.residence)) m.push("住まい");
      return {
        where: "アプリ" as const,
        id: a.id,
        name: a.name_kanji,
        phone: a.phone ?? "",
        info: [a.pass_first ? "一次通過済み（登録しません）" : "", a.stage, a.active ? "" : endLabel(a), a.source].filter(Boolean).join(" / "),
        matches: m,
        passed: !!a.pass_first,
        created_at: a.created_at,
      };
    })
    .filter((h) => h.matches.length);
}

// 同じ人とみなす：電話一致、または2項目以上一致（名前だけ一致は別人かもしれないので登録する）
// 無条件で対象外：36歳以上・英語の名前
export function autoExclude(f: EntryData): string | null {
  const age = Number((f.age ?? "").normalize("NFKC").match(/\d+/)?.[0] ?? 0);
  if (age >= 36) return "36歳以上";
  const n = (f.name_kanji || f.name_kana || "").normalize("NFKC");
  if (/[A-Za-z]/.test(n) && !/[ぁ-んァ-ヶ一-龠々]/.test(n)) return "英語の名前";
  return null;
}

export const sameHit = (h: Hit) => h.matches.includes("電話") || h.matches.length >= 2;
// 登録しない重複：アプリにいる同じ人で、一次通過済み。一次通過していなければ過去に応募があっても新しく登録する（アプリ・スプシとも）
export const blocksEntry = (h: Hit) => h.where === "アプリ" && sameHit(h) && !!h.passed;
