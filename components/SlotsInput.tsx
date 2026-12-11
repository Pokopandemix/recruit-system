"use client";
import { useState } from "react";
import { formatSlots, parseSlots, type Slot } from "@/lib/slots";
import { ImeInput } from "@/components/ImeInput";

// 日時（＋リーダー名）を何回分でも追加できる入力欄
export default function SlotsInput({ value, onChange, leaders }: { value: string; onChange: (v: string) => void; leaders: boolean }) {
  const [rows, setRows] = useState<Slot[]>(() => {
    const p = parseSlots(value, leaders);
    return p.length ? p : [{ date: "", time: "", names: "" }];
  });
  const update = (next: Slot[]) => {
    setRows(next);
    onChange(formatSlots(next, leaders));
  };
  const set = (i: number, k: keyof Slot, v: string) => update(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const box = "min-h-[36px] rounded-lg bg-fill/[0.1] px-2 text-[15px] outline-none";

  return (
    <div className="space-y-1.5">
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5">
          {!leaders && <span className="w-12 shrink-0 text-[13px] text-label2">第{i + 1}回</span>}
          <input type="date" value={r.date} onChange={(e) => set(i, "date", e.target.value)} className={`${box} min-w-[8.5rem] ${r.date ? "text-label" : "text-label3"}`} />
          <input type="time" value={r.time} onChange={(e) => set(i, "time", e.target.value)} className={`${box} w-[6.5rem] ${r.time ? "text-label" : "text-label3"}`} />
          {leaders && (
            <ImeInput value={r.names} onValue={(v) => set(i, "names", v)} placeholder="リーダー名（豊嶋、根岸）" className={`${box} min-w-0 flex-1 basis-40`} />
          )}
          {(rows.length > 1 || r.date) && (
            <button type="button" onClick={() => update(rows.length > 1 ? rows.filter((_, j) => j !== i) : [{ date: "", time: "", names: "" }])} className="px-1 text-label3" aria-label="削除">
              ✕
            </button>
          )}
        </div>
      ))}
      <button type="button" onClick={() => setRows([...rows, { date: "", time: "", names: "" }])} className="text-[14px] font-semibold text-accent">
        ＋ {leaders ? "リーダー紹介を追加" : `第${rows.length + 1}回を追加`}
      </button>
    </div>
  );
}
