"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader, useToast } from "@/components/ui";
import { addDays, todayJst, type Item, type Period, type Question, type ReportResult, type ReportSettings } from "@/lib/report";

type Run = { id: string; created_at: string; status: string; pending: number; daily: string | null; monthly: string | null; auto: boolean; error: string | null };
type Data = { result: ReportResult; settings: ReportSettings; fetchedAt: string; companies: string[]; areas: string[]; runs: Run[] };
type Draft = { answer: string; note: string };
type Status = "未作成" | "データ取得中" | "照合中" | "再集計中" | "作成完了" | "確認待ち" | "取得エラー";

const SEP = "━━━━━━━━━━━━";
const time = (iso: string) => new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export default function ReportPage() {
  const toast = useToast();
  const [day, setDay] = useState(addDays(todayJst(), -1)); // 開いたときは昨日
  const [data, setData] = useState<Data | null>(null);
  const [status, setStatus] = useState<Status>("未作成");
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    async (d: string, again = false) => {
      setStatus(again ? "再集計中" : "データ取得中");
      setError(null);
      try {
        const r = await fetch(`/api/report?date=${d}`, { cache: "no-store" });
        setStatus("照合中");
        const j = await r.json();
        if (!r.ok || j.error) throw new Error(j.error ?? `取得できませんでした（${r.status}）`);
        const done = !j.result.questions.length; // 完成版はサーバー側で履歴に保存済み
        setData(j);
        setStatus(done ? "作成完了" : "確認待ち");
      } catch (e) {
        setError((e as Error).message);
        setStatus("取得エラー");
      }
    },
    []
  );
  // 日付を変えたら表示を消すだけ（集計は「集計」ボタンを押したときだけ）
  useEffect(() => {
    setData(null);
    setError(null);
    setStatus("未作成");
  }, [day]);

  const r = data?.result;
  const pending = r?.questions.length ?? 0;
  const ready = !!r && pending === 0 && !r.checks.length;
  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.show(`${label}をコピーしました`);
    } catch {
      toast.show("コピーできませんでした");
    }
  };

  async function saveAnswers(qs: Question[]) {
    const list = qs.filter((q) => drafts[q.key]?.answer?.trim());
    if (!list.length) return toast.show("回答を選んでください");
    setSaving(true);
    for (const q of list) {
      const d = drafts[q.key];
      const res = await fetch("/api/report/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicantId: q.applicantId, kind: q.kind, ref: q.day ?? "", answer: d.answer, note: d.note, fp: q.fp, toData: q.toData }),
      }).then((x) => x.json()).catch(() => ({ error: "通信できませんでした" }));
      if (res.error) {
        setSaving(false);
        return setError(`${q.name}：${res.error}`);
      }
      // 一次の結果はTimeTreeの予定にも反映（詳細画面と同じ）
      if (q.kind === "first" && ["通過", "落ち", "辞退"].includes(d.answer))
        void fetch("/api/timetree/first-result", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: q.applicantId, result: d.answer }) });
    }
    setSaving(false);
    setDrafts({});
    toast.show(`${list.length}件の回答を保存しました。再集計します`);
    await load(day, true);
  }

  return (
    <div className="space-y-5">
      {toast.node}
      <PageHeader title="レポート出力" />

      {/* 対象日 */}
      <section className="card space-y-3 p-4">
        <div className="flex items-center gap-2">
          <button onClick={() => setDay(addDays(day, -1))} className="press rounded-full bg-fill/[0.12] px-3 py-2 text-[15px] text-accent" aria-label="前日">
            ‹
          </button>
          <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="field flex-1 text-center" />
          <button onClick={() => setDay(addDays(day, 1))} className="press rounded-full bg-fill/[0.12] px-3 py-2 text-[15px] text-accent" aria-label="翌日">
            ›
          </button>
        </div>
        <button onClick={() => void load(day, !!data)} disabled={/中$/.test(status)} className="tile press w-full py-3 text-[16px]">
          {/中$/.test(status) ? "集計中…" : "集計"}{pending ? `（確認待ち ${pending}件）` : ""}
        </button>
        <p className="text-[13px] text-label2">
          状態：<b className={status === "取得エラー" ? "text-ios-red" : status === "確認待ち" ? "text-ios-orange" : "text-label"}>{status === "確認待ち" ? `確認待ち（残り${pending}件）` : status}</b>
          {data && ` · データ取得 ${time(data.fetchedAt)}（アプリの最新データ）`}
        </p>
      </section>

      <SheetSync />
      <SheetSync out />

      {error && (
        <div className="rounded-2xl bg-ios-red/10 p-4 text-[14px] text-ios-red">
          <p className="font-semibold">【取得エラー】</p>
          <p>{error}</p>
          <p className="mt-1 text-label2">通信状況を確認して「集計」をもう一度押してください。続く場合はこの文面を送ってください。</p>
        </div>
      )}

      {r && r.checks.length > 0 && (
        <div className="rounded-2xl bg-ios-red/10 p-4 text-[14px] text-ios-red">
          <p className="font-semibold">【集計の不一致】完成版にできません</p>
          {r.checks.map((c) => <p key={c}>{c}</p>)}
        </div>
      )}

      {/* 確認事項 */}
      {r && pending > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[17px] font-semibold text-ios-orange">要確認 {pending}件</h2>
            <button onClick={() => void saveAnswers(r.questions)} disabled={saving} className="tile press px-4 py-2 text-[14px]" style={{ "--c": "var(--orange)" } as React.CSSProperties}>
              {saving ? "保存中…" : "まとめて保存"}
            </button>
          </div>
          {r.questions.map((q) => (
            <QuestionCard key={q.key} q={q} d={drafts[q.key] ?? { answer: "", note: "" }} set={(d) => setDrafts((x) => ({ ...x, [q.key]: d }))} onSave={() => void saveAnswers([q])} saving={saving} />
          ))}
        </section>
      )}

      {/* 日報・月報 */}
      {r && (
        <section className="space-y-3">
          <pre className={`card whitespace-pre-wrap p-4 font-sans text-[15px] leading-relaxed ${ready ? "" : "opacity-60"}`}>{`${r.dailyText}\n${SEP}\n${r.monthlyText}`}</pre>
          <Breakdown p={r.daily} />
          {!ready && <p className="px-1 text-[13px] text-ios-orange">確認事項に回答すると完成版になり、コピーできます（今の表示は仮の数字です）</p>}
          <button disabled={!ready} onClick={() => void copy(`${r.dailyText}\n${SEP}\n${r.monthlyText}`, "日報と月報")} className="tile press w-full py-3 text-[15px]" style={{ "--c": "var(--green)" } as React.CSSProperties}>
            コピー
          </button>
        </section>
      )}
    </div>
  );
}

// 応募管理スプシ・合格表の内容をアプリに反映（先に確認だけ→反映）
function SheetSync({ out = false }: { out?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<{ id: string; name: string; changes: string[] }[] | null>(null);
  const run = async (apply: boolean) => {
    setBusy(true);
    try {
      const r = await fetch(out ? "/api/push-sheets" : "/api/sync-sheets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apply }) });
      const j = await r.json();
      if (!r.ok || j.error) throw new Error(j.error ?? "失敗しました");
      if (apply) {
        toast.show(j.failed?.length ? `一部失敗：${j.failed.join("／")}` : `${j.changed.length}人を${out ? "スプシ" : "アプリ"}に反映しました`);
        setList(null);
      } else setList(j.changed);
    } catch (e) {
      toast.show((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card space-y-2 p-4">
      {toast.node}
      <div className="flex items-center justify-between gap-2">
        <p className="text-[15px] font-semibold">{out ? "アプリ → スプシに反映" : "スプシ → アプリに反映"}</p>
        <button onClick={() => void run(false)} disabled={busy} className="tile press px-3 py-1.5 text-[14px]">
          {busy && !list ? "確認中…" : "確認"}
        </button>
      </div>
      <p className="text-[12px] text-label2">
        {out
          ? "アプリの一次結果を応募管理のSTに、OB〜採用後の項目を合格表に書きます（スプシの空欄だけ。直近2日に応募・更新した人。1時間ごとにも自動で反映）"
          : "応募管理のST・合格表のOB／クロ面／スタートを、アプリの応募者に入れます（毎朝も自動で反映）"}
      </p>
      {list && (
        <>
          {list.length === 0 ? (
            <p className="text-[14px] text-label2">反映するものはありません</p>
          ) : (
            <ul className="max-h-80 space-y-1 overflow-auto text-[13px]">
              {list.map((x) => (
                <li key={x.id}>
                  <Link href={`/applicants/${x.id}`} className="font-semibold text-accent">{x.name}</Link>　{x.changes.join("／")}
                </li>
              ))}
            </ul>
          )}
          {list.length > 0 && (
            <button onClick={() => void run(true)} disabled={busy} className="tile press w-full py-2.5 text-[15px]" style={{ "--c": "var(--green)" } as React.CSSProperties}>
              {busy ? "反映中…" : `${list.length}人を反映する`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function QuestionCard({ q, d, set, onSave, saving }: { q: Question; d: Draft; set: (d: Draft) => void; onSave: () => void; saving: boolean }) {
  return (
    <div className="card space-y-2 p-4">
      <p className="text-[13px] font-semibold text-ios-orange">【要確認｜{q.title}】</p>
      <Link href={`/applicants/${q.applicantId}`} className="text-[17px] font-semibold text-accent">
        {q.name}
      </Link>
      {q.lines.filter(Boolean).map((l) => (
        <p key={l} className="text-[14px] text-label2">{l}</p>
      ))}
      {q.prev && <p className="text-[13px] text-ios-orange">元データが変わったので再確認です（前の回答：{q.prev.answer}）</p>}
      {q.input === "choice" && (
        <div className="flex flex-wrap gap-1.5">
          {q.options!.map((o) => (
            <button key={o} onClick={() => set({ ...d, answer: o })} className={`press rounded-full px-3 py-1.5 text-[14px] font-semibold ${d.answer === o ? "bg-accent text-white" : "bg-fill/[0.12] text-label"}`}>
              {o}
            </button>
          ))}
        </div>
      )}
      {q.input === "date" && (
        <div className="flex flex-wrap items-center gap-1.5">
          {q.suggest?.map((x) => (
            <button key={x.value} onClick={() => set({ ...d, answer: x.value })} className={`press rounded-full px-3 py-1.5 text-[14px] font-semibold ${d.answer === x.value ? "bg-accent text-white" : "bg-fill/[0.12] text-label"}`}>
              {x.label}
            </button>
          ))}
          <input type="date" value={d.answer} onChange={(e) => set({ ...d, answer: e.target.value })} className="field min-w-[9rem] flex-1" />
        </div>
      )}
      {q.input === "text" && <input value={d.answer} onChange={(e) => set({ ...d, answer: e.target.value })} placeholder="理由" className="field" />}
      <input value={d.note} onChange={(e) => set({ ...d, note: e.target.value })} placeholder="補足（任意）" className="field" />
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-label3">{q.toData ? "アプリの記録にも反映します" : "レポートだけに保存します"}</span>
        <button onClick={onSave} disabled={saving || !d.answer.trim()} className="tile press px-4 py-2 text-[14px]">
          回答を保存
        </button>
      </div>
    </div>
  );
}

// 今日の内訳：どの人が数えられているか（名前を押すと詳細へ）
function Breakdown({ p }: { p: Period }) {
  const rows: [string, Item[]][] = [
    ...Object.entries(p.first).map(([k, v]) => [`一次 ${k}`, v] as [string, Item[]]),
    ["OB設置", p.apply.OB設置],
    ...Object.entries(p.ob).map(([k, v]) => [`OB ${k}`, v] as [string, Item[]]),
    ["スタート", p.start],
  ];
  const list = rows.filter(([, v]) => v?.length);
  if (!list.length) return null;
  return (
    <details className="card p-4">
      <summary className="text-[15px] font-semibold text-accent">今日の内訳（名前）</summary>
      <div className="mt-2 space-y-2">
        {list.map(([k, v]) => (
          <div key={k}>
            <p className="text-[13px] font-semibold text-label2">{k}（{v.length}）</p>
            {v.map((it, i) => (
              <p key={`${it.id}${i}`} className="text-[14px]">
                {it.id.startsWith("sheet:") ? it.name : <Link href={`/applicants/${it.id}`} className="text-accent">{it.name}</Link>}
                <span className="text-label2">　{it.note}</span>
              </p>
            ))}
          </div>
        ))}
      </div>
    </details>
  );
}
