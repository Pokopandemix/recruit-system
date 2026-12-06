"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  supabase,
  STEPS,
  AREAS,
  BASIC_FIELDS,
  LEGACY_FIELDS,
  applyStep,
  deriveStage,
  type Applicant,
  type StatusHistory,
  type TextKey,
} from "@/lib/supabase";
import StatusBadge from "@/components/StatusBadge";

const field =
  "w-full rounded-lg border px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-gray-300";

export default function ApplicantDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [a, setA] = useState<Applicant | null>(null);
  const [history, setHistory] = useState<StatusHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  async function loadHistory() {
    const { data } = await supabase
      .from("status_history")
      .select("*")
      .eq("applicant_id", id)
      .order("changed_at", { ascending: false });
    setHistory((data ?? []) as StatusHistory[]);
  }

  useEffect(() => {
    (async () => {
      setLoading(true);
      const { data, error } = await supabase.from("applicants").select("*").eq("id", id).single();
      if (error) setError(error.message);
      else setA(data as Applicant);
      await loadHistory();
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  function flash(msg: string) {
    setNotice(msg);
    setTimeout(() => setNotice(null), 1800);
  }

  function setText(key: TextKey, value: string) {
    setA((p) => (p ? { ...p, [key]: value } : p));
    setDirty(true);
  }

  // チェックはタップした瞬間に保存
  async function toggleStep(index: number, checked: boolean) {
    if (!a) return;
    const next = applyStep(a, index, checked);
    const stage = deriveStage(next);
    const patch: Partial<Applicant> = { stage };
    STEPS.forEach((s) => (patch[s.key] = next[s.key]));
    setA({ ...a, ...patch });
    const { error } = await supabase.from("applicants").update(patch).eq("id", a.id);
    if (error) {
      setError(error.message);
      setA(a);
      return;
    }
    flash(`${STEPS[index].label}を${checked ? "チェック" : "解除"}しました`);
    loadHistory();
  }

  async function toggleActive(active: boolean) {
    if (!a) return;
    setA({ ...a, active });
    const { error } = await supabase.from("applicants").update({ active }).eq("id", a.id);
    if (error) setError(error.message);
    else flash(active ? "進行中に戻しました" : "脱落にしました");
  }

  async function save() {
    if (!a) return;
    const { id: _id, created_at, updated_at, ...payload } = a;
    const { error } = await supabase.from("applicants").update(payload).eq("id", a.id);
    if (error) {
      setError(error.message);
      return;
    }
    setDirty(false);
    flash("保存しました");
  }

  async function remove() {
    if (!a || !confirm("この求職者を削除しますか？")) return;
    await supabase.from("applicants").delete().eq("id", a.id);
    router.push("/");
  }

  if (loading) return <p className="text-sm text-gray-500">読み込み中...</p>;
  if (!a)
    return (
      <div className="space-y-4">
        <p className="text-sm text-rose-700">{error ?? "見つかりません"}</p>
        <Link href="/" className="text-sm underline">
          一覧へ戻る
        </Link>
      </div>
    );

  const areaOptions = AREAS.includes(a.location ?? "") || !a.location ? AREAS : [...AREAS, a.location];

  return (
    <div className="space-y-5 pb-4">
      <Link href="/" className="text-sm text-gray-500">
        ← 一覧へ戻る
      </Link>

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold">{a.name_kanji || "（無題）"}</h1>
          {a.name_kana && <p className="text-xs text-gray-400">{a.name_kana}</p>}
        </div>
        <StatusBadge stage={a.stage} active={a.active} />
      </div>

      {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      {/* 進捗チェック */}
      <section className="rounded-xl border bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-sm font-semibold text-gray-500">進捗</h2>
        <p className="mb-3 text-xs text-gray-400">タップで即保存。後ろを押すと手前も自動でチェック。外すのは1つずつ</p>
        <ol className="space-y-1.5">
          {STEPS.map((s, i) => (
            <li key={s.key}>
              <label
                className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 ${
                  a[s.key] ? "border-green-300 bg-green-50" : "bg-white"
                }`}
              >
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-green-600"
                  checked={a[s.key]}
                  onChange={(e) => toggleStep(i, e.target.checked)}
                />
                <span className="w-5 text-xs text-gray-400">{i + 1}</span>
                <span className={`font-medium ${a[s.key] ? "text-green-800" : "text-gray-700"}`}>{s.label}</span>
              </label>
            </li>
          ))}
        </ol>
        <div className="mt-3 flex items-center gap-3 border-t pt-3">
          <label className="flex items-center gap-2 whitespace-nowrap text-sm">
            <input type="checkbox" checked={!a.active} onChange={(e) => toggleActive(!e.target.checked)} />
            脱落
          </label>
          <input
            value={a.dropout_reason ?? ""}
            onChange={(e) => setText("dropout_reason", e.target.value)}
            placeholder="脱落理由（任意）"
            className="flex-1 rounded-lg border px-3 py-1.5 text-sm"
          />
        </div>
      </section>

      {/* 基本情報 */}
      <section className="rounded-xl border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-gray-500">基本情報</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs text-gray-500">大阪 or 東京</span>
            <select value={a.location ?? ""} onChange={(e) => setText("location", e.target.value)} className={field}>
              <option value="">未選択</option>
              {areaOptions.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
          {BASIC_FIELDS.map((f) => (
            <label key={f.key} className="block">
              <span className="text-xs text-gray-500">{f.label}</span>
              <input
                type={f.type ?? "text"}
                inputMode={f.type === "number" ? "numeric" : undefined}
                value={(a[f.key] as string | null) ?? ""}
                placeholder={f.placeholder}
                onChange={(e) => setText(f.key, e.target.value)}
                className={field}
              />
            </label>
          ))}
        </div>
        <label className="mt-3 block">
          <span className="text-xs text-gray-500">メモ</span>
          <textarea value={a.memo ?? ""} onChange={(e) => setText("memo", e.target.value)} rows={5} className={field} />
        </label>
      </section>

      {/* 旧項目 */}
      <details className="rounded-xl border bg-white p-4 shadow-sm">
        <summary className="cursor-pointer text-sm font-semibold text-gray-500">
          過去データ（スプシから取り込んだ旧項目）
        </summary>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {LEGACY_FIELDS.map((f) => (
            <label key={f.key} className="block">
              <span className="text-xs text-gray-500">{f.label}</span>
              <input
                value={(a[f.key] as string | null) ?? ""}
                onChange={(e) => setText(f.key, e.target.value)}
                className={field}
              />
            </label>
          ))}
        </div>
        {a.sources && <p className="mt-3 text-xs text-gray-400">取込元: {a.sources}</p>}
      </details>

      {/* 履歴 */}
      <section className="rounded-xl border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-gray-500">ステータス履歴</h2>
        {history.length === 0 ? (
          <p className="text-sm text-gray-500">履歴はありません。</p>
        ) : (
          <ol className="space-y-2">
            {history.map((h) => (
              <li key={h.id} className="flex items-center gap-3 text-sm">
                <StatusBadge stage={h.stage} />
                <span className="text-gray-500">{new Date(h.changed_at).toLocaleString("ja-JP")}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <div className="sticky bottom-0 -mx-4 flex items-center gap-3 border-t bg-white/95 px-4 py-3 backdrop-blur">
        <button
          onClick={save}
          disabled={!dirty}
          className="rounded-lg bg-gray-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          保存
        </button>
        {notice ? (
          <span className="text-sm text-green-600">{notice}</span>
        ) : dirty ? (
          <span className="text-sm text-amber-600">未保存の変更あり</span>
        ) : null}
        <button onClick={remove} className="ml-auto text-sm text-rose-600">
          削除
        </button>
      </div>
    </div>
  );
}
