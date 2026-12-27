"use client";
// OB者・クロ面者：スタッフ一覧のボタンから選ぶ（表記ゆれを防ぐ）。一覧にない人は「＋追加」で登録
import { useState } from "react";
import { canonical, normName } from "@/lib/staff";
import { useStaff } from "@/lib/use-me";

export default function StaffPick({ value, onChange, disabled = false }: { value: string | null | undefined; onChange: (v: string | null) => void; disabled?: boolean }) {
  const [list, add] = useStaff();
  const [err, setErr] = useState<string | null>(null);
  const cur = canonical(list, value);
  const names = list.map((s) => s.name);
  const extra = normName(cur) && !names.some((n) => normName(n) === normName(cur)) ? [cur] : []; // 一覧にない古い値も表示
  const pill = (on: boolean) =>
    `press rounded-full px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50 ${on ? "bg-accent text-white" : "bg-fill/[0.1] text-label"}`;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-1.5">
        {[...names, ...extra].map((n) => {
          const on = normName(n) === normName(cur);
          return (
            <button key={n} type="button" disabled={disabled} onClick={() => onChange(on ? null : n)} className={pill(on)}>
              {n}
              {extra.includes(n) && "（一覧にない）"}
            </button>
          );
        })}
        <button
          type="button"
          disabled={disabled}
          onClick={async () => {
            const n = window.prompt("スタッフ一覧に追加する名前（フルネーム推奨）")?.trim();
            if (!n) return;
            setErr(null);
            try {
              const l = await add(n);
              onChange(canonical(l, n));
            } catch (e) {
              setErr((e as Error).message);
            }
          }}
          className="press rounded-full border border-dashed border-label3 px-3 py-1.5 text-[13px] font-semibold text-label2 disabled:opacity-50"
        >
          ＋追加
        </button>
      </div>
      {err && <p className="text-[12px] text-ios-red">{err}</p>}
    </div>
  );
}
