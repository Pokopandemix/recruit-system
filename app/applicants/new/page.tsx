"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase, AREAS, BASIC_FIELDS, type TextKey } from "@/lib/supabase";

const field =
  "w-full rounded-lg border px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-gray-300";

export default function NewApplicantPage() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState<Partial<Record<TextKey, string>>>({ location: "" });

  function upd(k: TextKey, v: string) {
    setF((p) => ({ ...p, [k]: v }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name_kanji?.trim()) {
      setError("名前（漢字）は必須です");
      return;
    }
    setSaving(true);
    const payload = Object.fromEntries(
      Object.entries(f).map(([k, v]) => [k, v?.trim() ? v.trim() : null])
    );
    const { data, error } = await supabase
      .from("applicants")
      .insert({ ...payload, stage: "応募", active: true, sources: "アプリ" })
      .select("id")
      .single();
    setSaving(false);
    if (error) {
      setError(error.message);
      return;
    }
    router.push(`/applicants/${data!.id}`);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Link href="/" className="text-sm text-gray-500">
        ← 一覧へ戻る
      </Link>
      <h1 className="text-lg font-bold">求職者を追加</h1>

      {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <div className="grid grid-cols-1 gap-3 rounded-xl border bg-white p-4 shadow-sm sm:grid-cols-2">
        <label className="block">
          <span className="text-xs text-gray-500">大阪 or 東京</span>
          <select value={f.location ?? ""} onChange={(e) => upd("location", e.target.value)} className={field}>
            <option value="">未選択</option>
            {AREAS.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
        {BASIC_FIELDS.map((x) => (
          <label key={x.key} className="block">
            <span className="text-xs text-gray-500">
              {x.label}
              {x.key === "name_kanji" && <span className="text-rose-500"> *</span>}
            </span>
            <input
              type={x.type ?? "text"}
              inputMode={x.type === "number" ? "numeric" : undefined}
              value={f[x.key] ?? ""}
              placeholder={x.placeholder}
              onChange={(e) => upd(x.key, e.target.value)}
              className={field}
            />
          </label>
        ))}
      </div>

      <label className="block rounded-xl border bg-white p-4 shadow-sm">
        <span className="text-xs text-gray-500">メモ</span>
        <textarea value={f.memo ?? ""} onChange={(e) => upd("memo", e.target.value)} rows={4} className={field} />
      </label>

      <button
        type="submit"
        disabled={saving}
        className="w-full rounded-lg bg-gray-900 px-5 py-3 text-base font-medium text-white disabled:opacity-50"
      >
        {saving ? "保存中..." : "追加する"}
      </button>
    </form>
  );
}
