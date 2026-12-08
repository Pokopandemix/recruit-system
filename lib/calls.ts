// 対応中（コール管理）：履歴・温度感
import { supabase, toIsoDate, type Applicant } from "@/lib/supabase";

export type CallResult = "留守" | "時節" | "繋がった" | "SMS" | "対象外" | "外す" | "メモ";
export type Call = { id: string; applicant_id: string; at: string; result: CallResult; memo: string | null };

// 応募管理にいる人（一次通過前・一次の日時なし・アーカイブしていない）は、対応中にも入れる
// 応募管理の一覧と同じ条件（新しい順50人）で見て、対応中に入っていない人だけ入れる。入れた人数を返す
export async function syncEntryToCalls(): Promise<number> {
  const { data, error } = await supabase
    .from("applicants")
    .select("id,in_call,first_at")
    .eq("pass_first", false)
    .eq("active", true)
    .not("apply_date", "is", null)
    .neq("apply_date", "")
    .is("archived_at", null)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return 0;
  const ids = (data ?? []).filter((a) => !a.in_call && !a.first_at).map((a) => a.id as string);
  if (!ids.length) return 0;
  const { error: e2 } = await supabase.from("applicants").update({ in_call: true }).in("id", ids);
  return e2 ? 0 : ids.length;
}

export async function logCall(applicant_id: string, result: CallResult, memo?: string) {
  return supabase.from("calls").insert({ applicant_id, result, memo: memo?.trim() || null });
}

// ===== 温度感 =====
export type Temp = "熱い" | "普通" | "微妙";
export const TEMP_STYLE: Record<Temp, { dot: string; chip: string }> = {
  熱い: { dot: "bg-[#e5323b]", chip: "bg-[#e5323b] text-white" },
  普通: { dot: "bg-[#8e44ec]", chip: "bg-[#8e44ec] text-white" },
  微妙: { dot: "bg-[#0a84ff]", chip: "bg-[#0a84ff] text-white" },
};

const DAY = 86400000;
const jstDay = (t: number) => Math.floor((t + 9 * 3600000) / DAY);

// 応募から何日たったか（応募日がなければ登録日）
export function daysSinceApply(a: Pick<Applicant, "apply_date" | "created_at">, now = Date.now()): number {
  const iso = toIsoDate(a.apply_date);
  const t = iso ? new Date(`${iso}T00:00:00+09:00`).getTime() : new Date(a.created_at).getTime();
  return Math.max(0, jstDay(now) - jstDay(t));
}

// 上から見て最初に当てはまったもの
export function tempOf(a: Applicant, calls: Call[], now = Date.now()): { temp: Temp; why: string } {
  // 手で選んだ温度感が最優先
  if (a.temp_manual === "熱い" || a.temp_manual === "普通" || a.temp_manual === "微妙") return { temp: a.temp_manual, why: "手動で設定" };
  const days = daysSinceApply(a, now);
  const rusu = calls.filter((c) => c.result === "留守");
  if (a.sms_talked || calls.some((c) => c.result === "SMS")) return { temp: "熱い", why: "SMSでやり取りあり" };
  if (a.next_call_at) return { temp: "熱い", why: "時節が組めている" };
  if (days >= 6) return { temp: "微妙", why: `応募から${days}日` };
  if (rusu.length >= 6) {
    const ds = [...new Set(rusu.map((c) => jstDay(new Date(c.at).getTime())))].sort();
    if (ds.some((d, i) => i > 0 && d - ds[i - 1] === 1)) return { temp: "微妙", why: `2日連続で${rusu.length}回留守` };
  }
  if (days <= 3 && calls.length === 0) return { temp: "熱い", why: "まだかけていない" };
  if (rusu.length === 1) return { temp: "熱い", why: "1回留守" };
  if (days <= 2) return { temp: "熱い", why: `応募から${days}日` };
  return { temp: "普通", why: rusu.length ? `${rusu.length}回留守` : `応募から${days}日` };
}

// 「12/8 14:20」
export function fmt(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const j = new Date(d.getTime() + 9 * 3600000);
  return `${j.getUTCMonth() + 1}/${j.getUTCDate()} ${String(j.getUTCHours()).padStart(2, "0")}:${String(j.getUTCMinutes()).padStart(2, "0")}`;
}
