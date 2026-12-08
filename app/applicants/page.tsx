"use client";

import { ImeInput } from "@/components/ImeInput";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import TimeTreeButton from "@/components/TimeTreeButton";
import StartChip from "@/components/StartChip";
import NotesImport from "@/components/NotesImport";
import { PageHeader, Icon, AgeGender, Co } from "@/components/ui";
import { supabase, STAGES, searchFilter, autoDropStale, areaRow, areaDot, HOLD_DAYS, type Applicant } from "@/lib/supabase";
import StatusBadge, { Progress } from "@/components/StatusBadge";

const PAGE_SIZE = 50;
const STATES = [
  ["active", "進行中"],
  ["hold", "保留中"],
  ["check", "要確認"],
  ["ended", "脱落・不採用"],
  ["all", "すべて"],
] as const;

export default function HomePage() {
  const [list, setList] = useState<Applicant[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("all");
  const [state, setState] = useState("active");
  const [page, setPage] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // アカウント管理のボタンは管理者にだけ出す
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    fetch("/api/me")
      .then((r) => r.json())
      .then((j) => setIsAdmin(!!j.admin))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const cutoff = new Date(Date.now() - HOLD_DAYS * 86400000).toISOString();
    // 絞り込み条件と並び順（group: first=一次通過だけ / rest=それ以外 / all=指定ステータス）
    const make = (group: "first" | "rest" | "all", head = false) => {
      let query = supabase.from("applicants").select("*", { count: "exact", head });
      const f = searchFilter(q);
      if (f) query = query.or(f);
      query = query.or("pass_first.eq.true,first_at.not.is.null"); // 一次通過、または対応中で一次を入れた人
      if (group === "all" && stage !== "all") query = query.eq("stage", stage);
      if (group === "first") query = query.eq("stage", "一次通過");
      if (group === "rest") query = query.or("stage.is.null,stage.neq.一次通過");
      if (state === "active") query = query.eq("active", true);
      if (state === "hold") query = query.eq("active", true).not("hold_since", "is", null);
      if (state === "check") query = query.eq("active", true).or(`check_reason.not.is.null,hold_since.lt.${cutoff}`);
      if (state === "ended") query = query.eq("active", false);
      // 要確認（保留が長い人）を上に
      if (state === "active" || state === "hold")
        query = query.order("check_reason", { ascending: true, nullsFirst: false }).order("hold_since", { ascending: true, nullsFirst: false });
      return query.order("updated_at", { ascending: false });
    };
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE; // exclusive
    let rows: Applicant[] = [];
    let count = 0;
    let err: string | null = null;
    if (stage !== "all") {
      const r = await make("all").range(from, to - 1);
      if (r.error) err = r.error.message;
      rows = (r.data ?? []) as Applicant[];
      count = r.count ?? 0;
    } else {
      // 一次通過を一番上、そのあとに他のステータス
      const c = await make("first", true);
      if (c.error) err = c.error.message;
      const n1 = c.count ?? 0;
      if (!err && from < n1) {
        const r = await make("first").range(from, Math.min(to, n1) - 1);
        if (r.error) err = r.error.message;
        rows = (r.data ?? []) as Applicant[];
      }
      const r2From = Math.max(0, from - n1);
      const r2To = to - n1; // exclusive
      const r2 = !err && r2To > 0 ? await make("rest").range(r2From, r2To - 1) : await make("rest", true);
      if (r2.error) err = r2.error.message;
      if (r2To > 0) rows = rows.concat((r2.data ?? []) as Applicant[]);
      count = n1 + (r2.count ?? 0);
    }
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
                {isAdmin && (
                  <Link href="/users" className="btn-glass h-8 w-8 p-0" aria-label="アカウント">
                    {Icon.person()}
                  </Link>
                )}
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
              } ${k === "check" && state !== k ? "text-ios-red" : ""}`}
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
              <Link href={`/applicants/${a.id}`} className="flex items-center gap-3 py-2.5 pl-4 pr-3 transition-colors active:bg-fill/[0.12]">
                <span className={`h-2 w-2 shrink-0 rounded-full ${areaDot(a.location)}`} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] font-medium">
                    {a.name_kanji}
                    <AgeGender age={a.age} gender={a.gender} />
                    <Co a={a} />
                    {a.name_kana && <span className="ml-1.5 text-[12px] font-normal text-label3">{a.name_kana}</span>}
                  </p>
                  <p className="truncate text-[13px] text-label2">
                    {[a.location, a.source, a.job_title || a.desired_job, a.second_interview_at && `二次 ${a.second_interview_at}`].filter(Boolean).join(" · ")}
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
