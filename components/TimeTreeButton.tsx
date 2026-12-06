"use client";

import { useState } from "react";

type Result = {
  error?: string;
  total?: number;
  updated?: { name: string; field: string; value: string; title: string }[];
  unmatched?: string[];
  ambiguous?: string[];
};

export default function TimeTreeButton() {
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<Result | null>(null);

  async function run() {
    setBusy(true);
    setR(null);
    try {
      const res = await fetch("/api/timetree", { method: "POST" });
      setR(await res.json());
    } catch {
      setR({ error: "接続できませんでした" });
    }
    setBusy(false);
  }

  return (
    <div className="space-y-2">
      <button
        onClick={run}
        disabled={busy}
        className="w-full rounded-lg border bg-white px-4 py-2 text-sm font-medium shadow-sm disabled:opacity-50"
      >
        {busy ? "TimeTreeから取得中..." : "🗓 TimeTree情報更新"}
      </button>
      {r && (
        <div className="rounded-xl border bg-white p-3 text-sm shadow-sm">
          {r.error ? (
            <p className="text-rose-700">{r.error}</p>
          ) : (
            <>
              <p className="font-medium">
                予定{r.total}件 → {r.updated?.length ?? 0}人を更新
              </p>
              {!!r.updated?.length && (
                <ul className="mt-1 space-y-0.5 text-xs text-gray-600">
                  {r.updated.map((u, i) => (
                    <li key={i}>
                      {u.name}：{u.field}を {u.value} に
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
    </div>
  );
}
