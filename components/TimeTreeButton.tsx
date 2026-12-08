"use client";

import { useState } from "react";
import { autoDropStale } from "@/lib/supabase";
import { Busy, Icon } from "@/components/ui";

type Result = {
  error?: string;
  total?: number;
  updated?: { name: string; notes: string }[];
  unmatched?: string[];
  ambiguous?: string[];
  dropped?: number;
  sheet?: { updated?: string[]; notFound?: string[]; error?: string };
};

// 小さいボタン。結果は下からせり上がるシートで表示
export default function TimeTreeButton({ onDone }: { onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<Result | null>(null);

  async function run() {
    setBusy(true);
    setR(null);
    try {
      const res = await fetch("/api/timetree", { method: "POST" });
      const j: Result = await res.json();
      if (!j.error) j.dropped = await autoDropStale();
      setR(j);
      onDone?.();
    } catch {
      setR({ error: "接続できませんでした" });
    }
    setBusy(false);
  }

  return (
    <>
      <button
        onClick={run}
        disabled={busy}
        aria-busy={busy}
        className="btn-glass px-3 py-1 text-[13px]"
      >
        <Busy busy={busy}>
          {Icon.calendar()}
          TimeTree
        </Busy>
      </button>
      {r && (
        <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <button aria-label="閉じる" onClick={() => setR(null)} className="animate-fade-in absolute inset-0 bg-black/30" />
          <div className="glass animate-sheet-up relative max-h-[70vh] w-full max-w-md overflow-y-auto rounded-2.5xl p-4 text-[14px]">
          {r.error ? (
            <p className="text-ios-red">{r.error}</p>
          ) : (
            <>
              <p className="font-medium">
                予定{r.total}件 → {r.updated?.length ?? 0}人を更新
                {r.dropped ? ` ／ 来社から1ヶ月の${r.dropped}人を脱落に` : ""}
              </p>
              {!!r.updated?.length && (
                <ul className="mt-1 space-y-0.5 text-xs text-label2">
                  {r.updated.map((u, i) => (
                    <li key={i}>
                      {u.name}：{u.notes}
                    </li>
                  ))}
                </ul>
              )}
              {r.sheet?.error ? (
                <p className="mt-2 text-xs text-ios-orange">合格者スプシ：{r.sheet.error}</p>
              ) : (
                !!r.sheet?.updated?.length && (
                  <details className="mt-2 text-xs text-label2">
                    <summary>合格者スプシを更新（{r.sheet.updated.length}）</summary>
                    <ul className="mt-1">{r.sheet.updated.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  </details>
                )
              )}
              {!!r.sheet?.notFound?.length && (
                <details className="mt-2 text-xs text-label2">
                  <summary>合格者スプシに見つからない人（{r.sheet.notFound.length}）</summary>
                  <ul className="mt-1">{r.sheet.notFound.map((t, i) => <li key={i}>{t}</li>)}</ul>
                </details>
              )}
              {!!r.ambiguous?.length && (
                <details className="mt-2 text-xs text-ios-orange">
                  <summary>同名がいて反映しなかった予定（{r.ambiguous.length}）</summary>
                  <ul className="mt-1">{r.ambiguous.map((t, i) => <li key={i}>{t}</li>)}</ul>
                </details>
              )}
              {!!r.unmatched?.length && (
                <details className="mt-2 text-xs text-label2">
                  <summary>該当者が見つからない予定（{r.unmatched.length}）</summary>
                  <ul className="mt-1">{r.unmatched.map((t, i) => <li key={i}>{t}</li>)}</ul>
                </details>
              )}
            </>
          )}
            <button onClick={() => setR(null)} className="btn-tinted mt-3 w-full">
              閉じる
            </button>
          </div>
        </div>
      )}
    </>
  );
}
