"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase, normKana, MAIN_FIELDS, OTHER_FIELDS, fieldPatch, todayYmd, type TextKey } from "@/lib/supabase";
import FieldList from "@/components/FieldList";
import { Busy, PageHeader, useDone } from "@/components/ui";

export default function NewApplicantPage() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [done, flash] = useDone();
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState<Partial<Record<TextKey, string>>>({ location: "" });

  function upd(k: TextKey, v: string) {
    setF((p) => ({ ...p, ...fieldPatch(k, v) }) as typeof p);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name_kanji?.trim()) {
      setError("名前（漢字）は必須です");
      return;
    }
    setSaving(true);
    const payload = Object.fromEntries(
      Object.entries(f).map(([k, v]) => [k, k === "name_kana" ? normKana(v) || null : v?.trim() ? v.trim() : null])
    );
    const { data, error } = await supabase
      .from("applicants")
      .insert({ ...payload, apply_date: payload.apply_date || todayYmd(), stage: "応募", active: true, sources: "アプリ" })
      .select("id")
      .single();
    setSaving(false);
    if (error) {
      setError(error.message);
      return;
    }
    await flash(); // ✓を見せてから移動
    router.push(`/applicants/${data!.id}`);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <PageHeader
        title="求職者を追加"
        back={{ href: "/applicants", label: "採用管理" }}
        right={
          <button type="submit" disabled={saving || done} aria-busy={saving || done} className="btn-primary">
            <Busy busy={saving} done={done}>
              追加
            </Busy>
          </button>
        }
      />
      {error && <p className="rounded-2xl bg-ios-red/10 px-4 py-2.5 text-[14px] text-ios-red">{error}</p>}
      <section>
        <h2 className="section-title">① 一次面談ヒアリング</h2>
        <FieldList compact fields={MAIN_FIELDS} get={(k) => f[k]} set={upd} />
      </section>
      <section>
        <h2 className="section-title">その他</h2>
        <FieldList compact fields={OTHER_FIELDS} get={(k) => f[k]} set={upd} />
      </section>
      <button type="submit" disabled={saving || done} aria-busy={saving || done} className="btn-primary w-full py-3 text-[17px]">
        <Busy busy={saving} done={done}>
          追加する
        </Busy>
      </button>
    </form>
  );
}
