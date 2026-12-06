import { STEPS, type Applicant, type StepKey } from "@/lib/supabase";

const colors: Record<string, string> = {
  応募: "bg-gray-100 text-gray-700",
  一次通過: "bg-sky-100 text-sky-700",
  来社: "bg-blue-100 text-blue-700",
  採用: "bg-indigo-100 text-indigo-700",
  合格連絡: "bg-violet-100 text-violet-700",
  オリテ: "bg-amber-100 text-amber-700",
  社長面談: "bg-orange-100 text-orange-700",
  スタート: "bg-green-100 text-green-700",
};

export default function StatusBadge({
  stage,
  active,
}: {
  stage: string;
  active?: boolean;
}) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <span
        className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${
          colors[stage] ?? "bg-gray-100 text-gray-700"
        }`}
      >
        {stage}
      </span>
      {active === false && (
        <span className="inline-block whitespace-nowrap rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-600">
          脱落
        </span>
      )}
    </span>
  );
}

// 7段階の進み具合を小さなバーで表示
export function Progress({ a }: { a: Pick<Applicant, StepKey> }) {
  return (
    <span className="flex gap-0.5" aria-hidden>
      {STEPS.map((s) => (
        <span
          key={s.key}
          className={`h-1.5 w-3 rounded-full ${a[s.key] ? "bg-green-500" : "bg-gray-200"}`}
        />
      ))}
    </span>
  );
}
