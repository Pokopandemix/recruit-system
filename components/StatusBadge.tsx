import { STEPS, dropoutIndex, type Applicant, type StepKey } from "@/lib/supabase";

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
  dropout,
  endType = "脱落",
}: {
  stage: string;
  active?: boolean;
  dropout?: string;
  endType?: string;
}) {
  if (active === false) {
    return (
      <span
        className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${
          endType === "不採用" ? "bg-slate-200 text-slate-700" : "bg-rose-100 text-rose-700"
        }`}
      >
        {endType}
        {dropout ? `・${dropout}` : ""}
      </span>
    );
  }
  return (
    <span
      className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${
        colors[stage] ?? "bg-gray-100 text-gray-700"
      }`}
    >
      {stage}
    </span>
  );
}

// 7段階の進み具合を小さなバーで表示。脱落した段階は赤
export function Progress({ a }: { a: Pick<Applicant, StepKey | "active"> & { end_type?: string | null } }) {
  const drop = a.active ? -1 : dropoutIndex(a);
  return (
    <span className="flex gap-0.5" aria-hidden>
      {STEPS.map((s, i) => (
        <span
          key={s.key}
          className={`h-1.5 w-3 rounded-full ${
            a[s.key] ? (a.active ? "bg-green-500" : "bg-gray-400") : i === drop ? (a.end_type === "不採用" ? "bg-slate-500" : "bg-rose-500") : "bg-gray-200"
          }`}
        />
      ))}
    </span>
  );
}
