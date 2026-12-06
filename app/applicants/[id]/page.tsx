"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  supabase,
  STEPS,
  AREAS,
  BASIC_FIELDS,
  applyStep,
  dropoutIndex,
  dropoutPhase,
  endLabel,
  type EndType,
  deriveStage,
  type Applicant,
  type TextKey,
} from "@/lib/supabase";
import StatusBadge from "@/components/StatusBadge";

const field =
  "w-full rounded-lg border px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-gray-300";

export default function ApplicantDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [a, setA] = useState<Applicant | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const { data, error } = await supabase.from("applicants").select("*").eq("id", id).single();
      if (error) setError(error.message);
      else setA(data as Applicant);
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
  }

  async function setEnd(type: EndType | null) {
    if (!a) return;
    const patch = { active: type === null, end_type: type };
    setA({ ...a, ...patch });
    const { error } = await supabase.from("applicants").update(patch).eq("id", a.id);
    if (error) {
      setError(error.message);
      setA(a);
    } else flash(type ? `${type}にしました` : "進行中に戻しました");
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

  const drop = dropoutIndex(a);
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
        <StatusBadge stage={a.stage} active={a.active} dropout={dropoutPhase(a)} endType={endLabel(a)} />
      </div>

      {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      {/* 進捗チェック */}
      <section className={`rounded-xl border bg-white p-4 shadow-sm ${a.active ? "" : endLabel(a) === "不採用" ? "border-slate-300" : "border-rose-200"}`}>
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-500">進捗</h2>
          {!a.active && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                endLabel(a) === "不採用" ? "bg-slate-200 text-slate-700" : "bg-rose-100 text-rose-700"
              }`}
            >
              {endLabel(a)}：{dropoutPhase(a)}
            </span>
          )}
        </div>
        <p className="mb-3 text-xs text-gray-400">タップで即保存。後ろを押すと手前も自動でチェック。外すのは1つずつ</p>
        <ol className="space-y-1.5">
          {STEPS.map((s, i) => {
            const dropHere = !a.active && i === drop;
            const after = !a.active && i >= drop;
            return (
              <li key={s.key}>
                {dropHere && <DropMarker type={endLabel(a)} phase={dropoutPhase(a)} />}
                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 ${
                    a[s.key]
                      ? a.active
                        ? "border-green-300 bg-green-50"
                        : "border-gray-200 bg-gray-50"
                      : after
                        ? "border-dashed bg-white opacity-50"
                        : "bg-white"
                  }`}
                >
                  <input
                    type="checkbox"
                    className={`h-5 w-5 ${a.active ? "accent-green-600" : "accent-gray-500"}`}
                    checked={a[s.key]}
                    onChange={(e) => toggleStep(i, e.target.checked)}
                  />
                  <span className="w-5 text-xs text-gray-400">{i + 1}</span>
                  <span
                    className={`font-medium ${
                      a[s.key] ? (a.active ? "text-green-800" : "text-gray-600") : "text-gray-700"
                    }`}
                  >
                    {s.label}
                  </span>
                </label>
              </li>
            );
          })}
          {!a.active && drop >= STEPS.length && <DropMarker type={endLabel(a)} phase={dropoutPhase(a)} />}
        </ol>

        {a.active ? (
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              onClick={() => setEnd("脱落")}
              className="rounded-lg border border-rose-200 px-3 py-2.5 text-sm font-medium text-rose-600 hover:bg-rose-50"
            >
              ✕ 脱落（{dropoutPhase(a)}）
              <span className="block text-[11px] font-normal text-rose-400">本人都合・連絡途絶など</span>
            </button>
            <button
              onClick={() => setEnd("不採用")}
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              ✕ 不採用（{dropoutPhase(a)}）
              <span className="block text-[11px] font-normal text-slate-400">会社判断</span>
            </button>
          </div>
        ) : (
          <div
            className={`mt-4 space-y-2 rounded-lg p-3 ${endLabel(a) === "不採用" ? "bg-slate-100" : "bg-rose-50"}`}
          >
            <input
              value={a.dropout_reason ?? ""}
              onChange={(e) => setText("dropout_reason", e.target.value)}
              placeholder={`${endLabel(a)}理由（任意・下の保存で保存）`}
              className="w-full rounded-lg border bg-white px-3 py-2 text-sm"
            />
            <div className="flex items-center gap-4 text-sm">
              <button onClick={() => setEnd(endLabel(a) === "不採用" ? "脱落" : "不採用")} className="text-gray-600 underline">
                {endLabel(a) === "不採用" ? "脱落" : "不採用"}に変更
              </button>
              <button onClick={() => setEnd(null)} className="font-medium text-gray-600 underline">
                進行中に戻す
              </button>
            </div>
          </div>
        )}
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

function DropMarker({ type, phase }: { type: string; phase: string }) {
  const ng = type === "不採用";
  return (
    <div className={`my-2 flex items-center gap-2 text-xs font-semibold ${ng ? "text-slate-600" : "text-rose-600"}`}>
      <span className={`h-px flex-1 ${ng ? "bg-slate-400" : "bg-rose-300"}`} />
      ✕ ここで{type}（{phase}）
      <span className={`h-px flex-1 ${ng ? "bg-slate-400" : "bg-rose-300"}`} />
    </div>
  );
}
