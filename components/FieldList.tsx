"use client";

import {
  fromIsoDate,
  fromIsoDateTime,
  toIsoDate,
  toIsoDateTime,
  type FieldSpec,
  type TextKey,
} from "@/lib/supabase";

const input =
  "min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-sm focus:border-gray-400 focus:outline-none";

// 「ラベル：入力」を1列で詰めて並べる
export default function FieldList({
  fields,
  get,
  set,
  required = ["name_kanji"],
}: {
  fields: FieldSpec[];
  get: (k: TextKey) => string | null | undefined;
  set: (k: TextKey, v: string) => void;
  required?: TextKey[];
}) {
  return (
    <div className="divide-y divide-gray-100">
      {fields.map((f) => (
        <label key={f.key} className="flex items-start gap-2 py-1">
          <span className="w-[5.5rem] shrink-0 pt-1.5 text-xs text-gray-500">
            {f.label}
            {required.includes(f.key) && <span className="text-rose-500">*</span>}
          </span>
          <Field f={f} v={get(f.key) ?? ""} on={(v) => set(f.key, v)} />
        </label>
      ))}
    </div>
  );
}

function Field({ f, v, on }: { f: FieldSpec; v: string; on: (v: string) => void }) {
  switch (f.kind) {
    case "select": {
      const opts = f.options ?? [];
      const extra = v && !opts.includes(v); // 選択肢にない古い値も消さずに表示
      return (
        <select value={v} onChange={(e) => on(e.target.value)} className={`${input} ${v ? "" : "text-gray-400"}`}>
          <option value="">未選択</option>
          {extra && <option value={v}>{v}（要修正）</option>}
          {opts.map((o) => (
            <option key={o} value={o} className="text-gray-900">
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
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex gap-1">
            <input
              type={dt ? "datetime-local" : "date"}
              value={iso}
              onChange={(e) =>
                on(dt ? fromIsoDateTime(e.target.value) : fromIsoDate(e.target.value, f.key !== "apply_date"))
              }
              className={input}
            />
            {v && (
              <button type="button" onClick={() => on("")} className="px-1 text-xs text-gray-400">
                ✕
              </button>
            )}
          </span>
          {v && !iso && <span className="text-[11px] text-amber-600">元の値: {v}（日付で入れ直してください）</span>}
        </span>
      );
    }
    case "textarea":
      return <textarea value={v} onChange={(e) => on(e.target.value)} rows={3} className={input} />;
    default:
      return (
        <input
          type={f.kind ?? "text"}
          inputMode={f.kind === "number" ? "numeric" : f.kind === "tel" ? "tel" : undefined}
          value={v}
          onChange={(e) => on(e.target.value)}
          className={input}
        />
      );
  }
}
