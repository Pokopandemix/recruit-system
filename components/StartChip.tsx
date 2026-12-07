import { startInfo, type Applicant } from "@/lib/supabase";
import { Icon } from "@/components/ui";

// スタート予定日のカプセル。予定は青、当日はオレンジ、スタート済みは緑、過ぎて未スタートは赤
export default function StartChip({ a, size = "sm" }: { a: Applicant; size?: "sm" | "md" }) {
  const s = startInfo(a);
  if (!s) return null;
  const [text, tone] = s.started
    ? [`${s.date} スタート済み`, "bg-ios-green/15 text-green-700 dark:text-green-300"]
    : s.days > 0
      ? [`${s.date} スタート · あと${s.days}日`, "bg-accent/10 text-accent"]
      : s.days === 0
        ? [`今日スタート · ${s.date}`, "bg-ios-orange/15 text-ios-orange"]
        : [`${s.date} スタート予定 · ${-s.days}日経過`, "bg-ios-red/10 text-ios-red"];
  const sz = size === "md" ? "px-2.5 py-1 text-[13px]" : "px-2 py-0.5 text-[11px]";
  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-full font-medium ${tone} ${sz}`}>
      {Icon.calendar(size === "md" ? "h-3.5 w-3.5 shrink-0" : "h-3 w-3 shrink-0")}
      <span className="truncate">{text}</span>
    </span>
  );
}
