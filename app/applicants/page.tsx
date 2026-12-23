"use client";

import { ImeInput } from "@/components/ImeInput";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import TimeTreeButton from "@/components/TimeTreeButton";
import StartChip from "@/components/StartChip";
import NotesImport from "@/components/NotesImport";
import { PageHeader, Icon, AgeGender, Co } from "@/components/ui";
import { supabase, STAGES, searchFilter, autoDropStale, areaRow, areaDot, secondAt, type Applicant } from "@/lib/supabase";
import StatusBadge, { Progress } from "@/components/StatusBadge";

const PAGE_SIZE = 50;
const STATES = [
  ["working", "稼働中"],
  ["before", "スタート前"],
] as const;

export default function HomePage() {
  const [list, setList] = useState<Applicant[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("all");
  const [state, setState] = useState("working");
  const [page, setPage] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    // 採用した人（最終面接でクローズ）だけ。稼働中＝スタートした人／スタート前＝まだスタートしていない人
    // 名前・電話で検索したときは、状態に関係なく全員から探す
    let query = supabase.from("applicants").select("*", { count: "exact" });
    const f = searchFilter(q);
    if (f) query = query.or(f);
    else {
      query = query.eq("hired", true).eq("active", true);
      query = state === "working" ? query.eq("started", true) : query.or("started.is.null,started.eq.false");
    }
    if (stage !== "all") query = query.eq("stage", stage);
    const from = page * PAGE_SIZE;
    const r = await query.order("updated_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
    const err = r.error?.message ?? null;
    const rows = (r.data ?? []) as Applicant[];
    const count = r.count ?? 0;
    if (err) setError(`読み込みエラー: ${err}`);
    else {
      setList(rows);
      setTotal(count);
      setError(null);
    }
    setLoading(false);
  }, [q, stage, state, page, reloadKey]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  // 来社から1ヶ月止まっている人を自動で脱落に
  useEffect(() => {
    autoDropStale().then((n) => {
      if (n > 0) {
        setNotice(`来社から1ヶ月たった${n}人を自動で脱落にしました`);
        setReloadKey((k) => k + 1);
      }
    });
  }, []);

  useEffect(() => setPage(0), [q, stage, state]);
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full">
          <PageHeader
            title="採用管理"
            right={
              <>
                <NotesImport
                  variant="header"
                  onSaved={(next) => {
                    setNotice(`${next.name_kanji} に記録しました`);
                    setReloadKey((k) => k + 1);
                  }}
                />
                <TimeTreeButton onDone={() => setReloadKey((k) => k + 1)} />
                <Link href="/applicants/new" className="btn-primary h-8 w-8 p-0" aria-label="追加">
                  {Icon.plus("h-5 w-5")}
                </Link>
              </>
            }
          />
        </div>
      </div>

      {/* 検索 */}
      <label className="flex items-center gap-2 rounded-xl bg-fill/[0.12] px-3 py-2 text-label2">
        {Icon.search()}
        <ImeInput
          value={q}
          onValue={setQ}
          placeholder="検索"
          className="w-full bg-transparent text-[16px] text-label outline-none placeholder:text-label2"
        />
      </label>

      {/* 状態の切り替え（セグメント） */}
      <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
        <div className="flex w-max gap-1 rounded-full bg-fill/[0.12] p-0.5">
          {STATES.map(([k, label]) => (
            <button
              key={k}
              onClick={() => setState(k)}
              className={`press rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-all duration-300 ease-spring ${
                state === k ? "bg-surface text-label shadow-sm" : "text-label2"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between px-1">
        <p className="text-[13px] text-label2">{loading ? "読み込み中…" : `${total.toLocaleString()} 件`}</p>
        <select value={stage} onChange={(e) => setStage(e.target.value)} className="ios-select bg-transparent text-[13px] font-medium text-accent outline-none">
          <option value="all">全ステータス</option>
          {STAGES.slice(1).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {notice && <p className="glass animate-fade-up rounded-2xl px-4 py-2.5 text-[14px] text-ios-orange">{notice}</p>}
      {error && <p className="rounded-2xl bg-ios-red/10 px-4 py-2.5 text-[14px] text-ios-red">{error}</p>}

      {list.length > 0 && (
        <ul className="card animate-fade-up">
          {list.map((a) => (
            <li key={a.id} className={`row ${areaRow(a.location)}`}>
              <Link href={`/applicants/${a.id}`} className="flex items-center gap-3 py-2.5 pl-4 pr-3 hl">
                <span className={`h-2 w-2 shrink-0 rounded-full ${areaDot(a.location)}`} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] font-medium">
                    {a.name_kanji}
                    <AgeGender age={a.age} gender={a.gender} />
                    <Co a={a} />
                    {a.name_kana && <span className="ml-1.5 text-[12px] font-normal text-label3">{a.name_kana}</span>}
                  </p>
                  <p className="truncate text-[13px] text-label2">
                    {[a.location, a.source, a.job_title || a.desired_job, a.second_interview_at && `二次 ${secondAt(a)}`].filter(Boolean).join(" · ")}
                  </p>
                  {a.active && !a.started && (
                    <div className="mt-1">
                      <StartChip a={a} />
                    </div>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <StatusBadge a={a} />
                  <Progress a={a} />
                </div>
                <span className="text-label3">{Icon.chevron()}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {!loading && !error && list.length === 0 && <p className="py-10 text-center text-[15px] text-label3">該当なし</p>}

      {maxPage > 0 && (
        <div className="flex items-center justify-center gap-4 py-2">
          <button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0} className="btn-tinted">
            前へ
          </button>
          <span className="text-[13px] text-label2">
            {page + 1} / {maxPage + 1}
          </span>
          <button onClick={() => setPage((p) => Math.min(maxPage, p + 1))} disabled={page >= maxPage} className="btn-tinted">
            次へ
          </button>
        </div>
      )}
    </div>
  );
}
