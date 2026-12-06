import {
  STEPS,
  dropoutIndex,
  dropoutPhase,
  endLabel,
  isHold,
  needsCheck,
  type Applicant,
  type StepKey,
} from "@/lib/supabase";

// ステータスごとの色（ライト/ダーク両対応の半透明）
const colors: Record<string, string> = {
  応募: "bg-fill/[0.14] text-label2",
  一次通過: "bg-sky-500/15 text-sky-600 dark:text-sky-300",
  来社: "bg-blue-500/15 text-blue-600 dark:text-blue-300",
  採用: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300",
  合格連絡: "bg-violet-500/15 text-violet-600 dark:text-violet-300",
  オリテ: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  社長面談: "bg-orange-500/15 text-orange-600 dark:text-orange-300",
  スタート: "bg-ios-green/15 text-green-700 dark:text-green-300",
};
const base = "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-semibold";

// 状態バッジ：脱落・不採用／要確認／保留／ステータス
export default function StatusBadge({ a }: { a: Applicant }) {
  if (!a.active) {
    const ng = endLabel(a) === "不採用";
    return (
      <span className={`${base} ${ng ? "bg-fill/[0.18] text-label2" : "bg-ios-red/15 text-ios-red"}`}>
        {endLabel(a)}・{dropoutPhase(a)}
      </span>
    );
  }
  if (needsCheck(a)) return <span className={`${base} bg-ios-red text-white`}>要確認</span>;
  return (
    <span className="flex shrink-0 gap-1">
      {isHold(a) && <span className={`${base} bg-ios-orange/15 text-ios-orange`}>保留</span>}
      <span className={`${base} ${colors[a.stage] ?? colors["応募"]}`}>{a.stage}</span>
    </span>
  );
}

// 7段階の進み具合を小さなドットで表示。止まった段階は赤
export function Progress({ a }: { a: Pick<Applicant, StepKey | "active"> & { end_type?: string | null } }) {
  const drop = a.active ? -1 : dropoutIndex(a);
  return (
    <span className="flex gap-[3px]" aria-hidden>
      {STEPS.map((s, i) => (
        <span
          key={s.key}
          className={`h-1.5 w-1.5 rounded-full ${
            a[s.key]
              ? a.active
                ? "bg-ios-green"
                : "bg-label3"
              : i === drop
                ? a.end_type === "不採用"
                  ? "bg-label2"
                  : "bg-ios-red"
                : "bg-fill/25"
          }`}
        />
      ))}
    </span>
  );
}
