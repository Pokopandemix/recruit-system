"use client";

import { useState } from "react";
import { autoDropStale } from "@/lib/supabase";

type Result = {
  error?: string;
  total?: number;
  updated?: { name: string; notes: string }[];
  unmatched?: string[];
  ambiguous?: string[];
  dropped?: number;
};

// 小さいボタン。結果は下の行に全幅で出る（親は flex-wrap にする）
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
        className="whitespace-nowrap rounded-lg border bg-white px-2.5 py-1 text-xs font-medium shadow-sm disabled:opacity-50"
      >
        {busy ? "取得中..." : "🗓 TimeTree更新"}
      </button>
      {r && (
        <div className="order-last basis-full rounded-xl border bg-white p-3 text-sm shadow-sm">
          {r.error ? (
            <p className="text-rose-700">{r.error}</p>
          ) : (
            <>
              <p className="font-medium">
                予定{r.total}件 → {r.updated?.length ?? 0}人を更新
                {r.dropped ? ` ／ 来社から1ヶ月の${r.dropped}人を脱落に` : ""}
              </p>
              {!!r.updated?.length && (
                <ul className="mt-1 space-y-0.5 text-xs text-gray-600">
                  {r.updated.map((u, i) => (
                    <li key={i}>
                      {u.name}：{u.notes}
                    </li>
                  ))}
                </ul>
              )}
              {!!r.ambiguous?.length && (
                <details className="mt-2 text-xs text-amber-700">
                  <summary>同名がいて反映しなかった予定（{r.ambiguous.length}）</summary>
                  <ul className="mt-1">{r.ambiguous.map((t, i) => <li key={i}>{t}</li>)}</ul>
                </details>
              )}
              {!!r.unmatched?.length && (
                <details className="mt-2 text-xs text-gray-500">
                  <summary>該当者が見つからない予定（{r.unmatched.length}）</summary>
                  <ul className="mt-1">{r.unmatched.map((t, i) => <li key={i}>{t}</li>)}</ul>
                </details>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
