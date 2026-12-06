"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import TimeTreeButton from "@/components/TimeTreeButton";
import { supabase, STAGES, searchFilter, autoDropStale, areaRow, HOLD_DAYS, type Applicant } from "@/lib/supabase";
import StatusBadge, { Progress } from "@/components/StatusBadge";

const PAGE_SIZE = 50;

export default function HomePage() {
  const [list, setList] = useState<Applicant[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [stage, setStage] = useState("all");
  const [state, setState] = useState("active"); // active / hold / check / ended / all
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    let query = supabase
      .from("applicants")
      .select("*", { count: "exact" })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);

    const f = searchFilter(q);
    if (f) query = query.or(f);
    query = query.eq("pass_first", true);
    if (stage !== "all") query = query.eq("stage", stage);
    const cutoff = new Date(Date.now() - HOLD_DAYS * 86400000).toISOString();
    if (state === "active") query = query.eq("active", true);
    if (state === "hold") query = query.eq("active", true).not("hold_since", "is", null);
    if (state === "check") query = query.eq("active", true).lt("hold_since", cutoff);
    if (state === "ended") query = query.eq("active", false);
    // 要確認（保留1ヶ月以上）を上に
    if (state === "active" || state === "hold") query = query.order("hold_since", { ascending: true, nullsFirst: false });

    query = query.order("updated_at", { ascending: false });
    const { data, error, count } = await query;
    if (error) setError(error.message);
    else {
      setList((data ?? []) as Applicant[]);
      setTotal(count ?? 0);
      setError(null);
    }
    setLoading(false);
  }, [q, stage, state, page, reloadKey]);

  // 来社から1ヶ月止まっている人を自動で脱落に
  useEffect(() => {
    autoDropStale().then((n) => {
      if (n > 0) {
        setNotice(`来社から1ヶ月たった${n}人を自動で脱落にしました`);
        setReloadKey((k) => k + 1);
      }
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // フィルタ変更時はページを先頭へ
  useEffect(() => {
    setPage(0);
  }, [q, stage, state]);

  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-lg font-bold">採用管理</h1>
        <TimeTreeButton onDone={() => setReloadKey((k) => k + 1)} />
        <Link href="/applicants/new" className="rounded-lg bg-gray-900 px-2.5 py-1 text-xs font-medium text-white">
          ＋追加
        </Link>
      </div>

      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="氏名・カナ・電話で検索"
        className="w-full rounded-lg border px-3 py-2 text-sm"
      />

      <div className="flex items-center gap-2">
        <select
          value={stage}
          onChange={(e) => setStage(e.target.value)}
          className="flex-1 rounded-lg border px-2 py-2 text-sm"
        >
          <option value="all">全ステータス</option>
          {STAGES.slice(1).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select value={state} onChange={(e) => setState(e.target.value)} className="flex-1 rounded-lg border px-2 py-2 text-sm">
          <option value="active">進行中</option>
          <option value="hold">保留中</option>
          <option value="check">⚠ 要確認</option>
          <option value="ended">脱落・不採用</option>
          <option value="all">すべて</option>
        </select>
      </div>

      {notice && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">{notice}</p>}

      <p className="text-xs text-gray-500">
        {loading ? "読み込み中..." : `${total.toLocaleString()} 件`}
      </p>

      {error && (
        <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>
      )}

      <ul className="space-y-2">
        {list.map((a) => (
          <li key={a.id}>
            <Link
              href={`/applicants/${a.id}`}
              className={`flex items-center justify-between rounded-xl border p-3 shadow-sm active:opacity-80 ${areaRow(a.location)}`}
            >
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {a.name_kanji}
                  {a.name_kana ? (
                    <span className="ml-1 text-xs font-normal text-gray-400">
                      {a.name_kana}
                    </span>
                  ) : null}
                </p>
                <p className="mt-0.5 truncate text-xs text-gray-500">
                  {[a.location, a.source, a.desired_job, a.second_interview_at && `二次:${a.second_interview_at}`]
                    .filter(Boolean)
                    .join(" ・ ")}
                </p>
              </div>
              <div className="ml-2 flex flex-col items-end gap-1.5">
                <StatusBadge a={a} />
                <Progress a={a} />
              </div>
            </Link>
          </li>
        ))}
      </ul>

      {!loading && list.length === 0 && (
        <p className="text-sm text-gray-500">該当なし。</p>
      )}

      {maxPage > 0 && (
        <div className="flex items-center justify-center gap-4 py-2 text-sm">
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            className="rounded-lg border px-3 py-1 disabled:opacity-40"
          >
            前へ
          </button>
          <span className="text-gray-500">
            {page + 1} / {maxPage + 1}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(maxPage, p + 1))}
            disabled={page >= maxPage}
            className="rounded-lg border px-3 py-1 disabled:opacity-40"
          >
            次へ
          </button>
        </div>
      )}
    </div>
  );
}
