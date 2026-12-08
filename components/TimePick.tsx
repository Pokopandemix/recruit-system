"use client";

const pad = (n: number) => String(n).padStart(2, "0");

// 日付＋時＋分（10分単位）を選ぶ
export default function TimePick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [d, t = "10:00"] = value.split("T");
  const [h, m] = t.split(":");
  const set = (nd: string, nh: string, nm: string) => onChange(`${nd}T${nh}:${nm}`);
  const box = "min-h-[40px] rounded-xl bg-fill/[0.12] px-2 text-[15px] outline-none";
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <input type="date" value={d} onChange={(e) => e.target.value && set(e.target.value, h, m)} className={`${box} min-w-0 flex-1`} />
      <select value={h} onChange={(e) => set(d, e.target.value, m)} className={`${box} ios-select`}>
        {Array.from({ length: 24 }, (_, i) => pad(i)).map((x) => (
          <option key={x} value={x}>{Number(x)}時</option>
        ))}
      </select>
      <select value={m} onChange={(e) => set(d, h, e.target.value)} className={`${box} ios-select`}>
        {["00", "10", "20", "30", "40", "50"].map((x) => (
          <option key={x} value={x}>{x}分</option>
        ))}
      </select>
    </span>
  );
}

