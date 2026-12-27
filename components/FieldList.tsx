"use client";

import { useLayoutEffect, useRef } from "react";
import { ImeInput, ImeTextarea } from "@/components/ImeInput";
import SlotsInput from "@/components/SlotsInput";
import {
  fromIsoDate,
  fromIsoDateTime,
  toIsoDate,
  toIsoDateTime,
  toYmd,
  type FieldSpec,
  type TextKey,
} from "@/lib/supabase";

// 値の入力欄（iOSの設定画面のように右寄せ・枠なし）
const input =
  "min-w-0 flex-1 bg-transparent py-2.5 text-right text-[15px] text-label outline-none placeholder:text-label3 focus:text-accent";

// 「ラベル　値」の行をグループ化リストで並べる
export default function FieldList({
  fields,
  get,
  set,
  required = ["name_kanji"],
  compact = false,
  extra,
}: {
  fields: FieldSpec[];
  get: (k: TextKey) => string | null | undefined;
  set: (k: TextKey, v: string) => void;
  required?: TextKey[];
  compact?: boolean; // 2列に詰めて並べる（ラベルは小さく上に）
  extra?: Partial<Record<TextKey, React.ReactNode>>; // 項目名の横に出すボタンなど
}) {
  if (compact)
    return (
      <div className="card grid grid-cols-2 gap-x-2.5 gap-y-2 p-3">
        {(() => {
          // 2列の左側で1つだけ余る項目は横いっぱいにする（空きマスを作らない）
          const isWide = (f: FieldSpec) => f.kind === "textarea" || f.kind === "email" || f.kind === "datetime" || f.kind === "orite" || f.kind === "leaders";
          let col = 0;
          return fields.map((f, i) => {
            let wide = isWide(f);
            if (!wide && col === 0 && (i === fields.length - 1 || isWide(fields[i + 1]))) wide = true;
            col = wide ? 0 : (col + 1) % 2;
            return { f, wide };
          });
        })().map(({ f, wide }) => {
          // 日付は×を押しても選択画面が開かないよう label にしない
          const Box = f.kind === "date" || f.kind === "datetime" || f.kind === "orite" || f.kind === "leaders" ? "div" : "label";
          return (
          // ラベルを上に、その下に入力ボックス
          <Box key={f.key} className={`block min-w-0 ${wide ? "col-span-2" : ""}`}>
            <span className="mb-0.5 flex items-center gap-1.5 text-[12px] font-semibold leading-tight text-label2">
              {f.label}
              {required.includes(f.key) && <span className="ml-0.5 text-ios-red">*</span>}
              {extra?.[f.key]}
            </span>
            {f.kind === "orite" || f.kind === "leaders" ? (
              <SlotsInput value={get(f.key) ?? ""} onChange={(v) => set(f.key, v)} leaders={f.kind === "leaders"} />
            ) : f.kind === "textarea" ? (
              <span className="block rounded-lg bg-fill/[0.1] px-2.5 py-1.5 [&_textarea]:mt-0">
                <AutoTextarea value={get(f.key) ?? ""} onChange={(v) => set(f.key, v)} />
              </span>
            ) : (
              <span className="flex min-h-[36px] items-center rounded-lg bg-fill/[0.1] px-2.5 [&_input]:bg-transparent [&_input]:px-0 [&_input]:py-1 [&_input]:text-left [&_select]:py-1 [&_select]:text-left [&_select]:[text-align-last:left]">
                <Field f={f} v={get(f.key) ?? ""} on={(v) => set(f.key, v)} left />
              </span>
            )}
          </Box>
          );
        })}
      </div>
    );
  return (
    <div className="card">
      {fields.map((f) =>
        f.kind === "textarea" ? (
          <label key={f.key} className="row block px-4 py-2.5">
            <span className="text-[15px]">{f.label}</span>
            <AutoTextarea value={get(f.key) ?? ""} onChange={(v) => set(f.key, v)} />
          </label>
        ) : (
          <label key={f.key} className="row flex min-h-[44px] items-center gap-3 pl-4 pr-3">
            <span className="shrink-0 text-[15px]">
              {f.label}
              {required.includes(f.key) && <span className="text-ios-red">*</span>}
            </span>
            <Field f={f} v={get(f.key) ?? ""} on={(v) => set(f.key, v)} />
          </label>
        )
      )}
    </div>
  );
}

function Field({ f, v, on, left = false }: { f: FieldSpec; v: string; on: (v: string) => void; left?: boolean }) {
  switch (f.kind) {
    case "select": {
      const opts = f.options ?? [];
      const extra = v && !opts.includes(v) && !(f.key === "company" && /antrace|universe/i.test(v)); // 選択肢にない古い値も消さずに表示
      return (
        <select
          value={v}
          onChange={(e) => on(e.target.value)}
          className={`ios-select ${input} [text-align-last:right] ${v ? (extra ? "text-ios-orange" : "text-label2") : "text-label3"}`}
        >
          <option value="">未選択</option>
          {extra && <option value={v}>{v}（要修正）</option>}
          {opts.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    }
    case "date":
    case "datetime": {
      const dt = f.kind === "datetime";
      const iso = dt ? toIsoDateTime(v) : toIsoDate(v);
      return (
        <span className={`flex min-w-0 flex-1 flex-col py-1 ${left ? "items-start" : "items-end"}`}>
          <span className="flex min-w-0 max-w-full items-center gap-1.5">
            <input
              type={dt ? "datetime-local" : "date"}
              value={iso}
              onChange={(e) => on(dt ? fromIsoDateTime(e.target.value) : f.key === "apply_date" ? toYmd(e.target.value) : fromIsoDate(e.target.value))}
              className={`${dt ? "min-w-[10.5rem]" : "min-w-[7.5rem]"} min-h-[32px] max-w-[200px] rounded-lg bg-fill/[0.12] px-2 py-1 text-[15px] outline-none ${iso ? "text-label" : "text-label3"}`}
            />
            {v && (
              <button
                type="button"
                // ラベルの中なので、押したときに日時の選択画面が開いて今の時刻が入らないようにする
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  on("");
                }}
                className="text-label3"
                aria-label="クリア"
              >
                ✕
              </button>
            )}
          </span>
          {v && !iso && <span className="text-[11px] text-ios-orange">元の値: {v}</span>}
        </span>
      );
    }
    default:
      return (
        <ImeInput
          type={f.kind ?? "text"}
          inputMode={f.kind === "number" ? "numeric" : f.kind === "tel" ? "tel" : undefined}
          value={v}
          placeholder="未入力"
          onValue={on}
          className={input}
        />
      );
  }
}

// 中身の行数に合わせて高さが伸び縮みするテキスト欄
function AutoTextarea({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(fit, [value]);
  return (
    <ImeTextarea
      ref={ref}
      value={value}
      onValue={onChange}
      onInput={fit}
      rows={1}
      placeholder="入力"
      className="mt-1 block w-full resize-none overflow-hidden bg-transparent text-[15px] leading-[1.4] text-label outline-none placeholder:text-label3"
    />
  );
}
