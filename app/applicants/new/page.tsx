"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase, MAIN_FIELDS, OTHER_FIELDS, type TextKey } from "@/lib/supabase";
import FieldList from "@/components/FieldList";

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
    <form onSubmit={submit} className="space-y-3">
      <Link href="/" className="text-sm text-gray-500">
        ← 一覧へ戻る
      </Link>
      <h1 className="text-lg font-bold">求職者を追加</h1>

      {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <section className="rounded-xl border bg-white px-3 py-2 shadow-sm">
        <FieldList fields={MAIN_FIELDS} get={(k) => f[k]} set={upd} />
      </section>
      <section className="rounded-xl border bg-white px-3 py-2 shadow-sm">
        <h2 className="py-1 text-xs font-semibold text-gray-400">その他</h2>
        <FieldList fields={OTHER_FIELDS} get={(k) => f[k]} set={upd} />
      </section>

      <button
        type="submit"
        disabled={saving}
        className="w-full rounded-lg bg-gray-900 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
      >
        {saving ? "保存中..." : "追加する"}
      </button>
    </form>
  );
}
