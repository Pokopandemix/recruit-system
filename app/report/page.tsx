"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Collapsible, PageHeader, useToast } from "@/components/ui";
import { addDays, md, todayJst, type Item, type Period, type Question, type ReportResult, type ReportSettings } from "@/lib/report";

type Run = { id: string; created_at: string; status: string; pending: number; daily: string | null; monthly: string | null; auto: boolean; error: string | null };
type Data = { result: ReportResult; settings: ReportSettings; fetchedAt: string; companies: string[]; areas: string[]; runs: Run[] };
type Draft = { answer: string; note: string };
type Status = "未作成" | "データ取得中" | "照合中" | "再集計中" | "作成完了" | "確認待ち" | "取得エラー";

const SEP = "━━━━━━━━━━━━";
const time = (iso: string) => new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export default function ReportPage() {
  const toast = useToast();
  const [day, setDay] = useState(todayJst());
  const [data, setData] = useState<Data | null>(null);
  const [status, setStatus] = useState<Status>("未作成");
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"日報" | "月報">("日報");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const load = useCallback(
    async (d: string, again = false) => {
      setStatus(again ? "再集計中" : "データ取得中");
      setError(null);
      try {
        const r = await fetch(`/api/report?date=${d}`, { cache: "no-store" });
        setStatus("照合中");
        const j = await r.json();
        if (!r.ok || j.error) throw new Error(j.error ?? `取得できませんでした（${r.status}）`);
        const done = !j.result.questions.length;
        // 確認事項がなければ完成版を履歴に保存（同じ内容なら保存しない）
        if (done) {
          const s = await fetch("/api/report/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: d }) })
            .then((x) => x.json())
            .catch(() => null);
          if (s?.saved) {
            const again2 = await fetch(`/api/report?date=${d}`, { cache: "no-store" }).then((x) => x.json());
            if (!again2.error) j.runs = again2.runs;
          }
        }
        setData(j);
        setStatus(done ? "作成完了" : "確認待ち");
      } catch (e) {
        setError((e as Error).message);
        setStatus("取得エラー");
      }
    },
    []
  );
  useEffect(() => {
    setData(null);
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
        <div className="flex gap-2">
          {[["今日", todayJst()], ["昨日", addDays(todayJst(), -1)]].map(([l, d]) => (
            <button key={l} onClick={() => setDay(d)} className={`press rounded-full px-3 py-1 text-[13px] font-semibold ${day === d ? "bg-accent text-white" : "bg-fill/[0.12] text-label2"}`}>
              {l}
            </button>
          ))}
          <span className="ml-auto self-center text-[13px] text-label2">{md(day)}</span>
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <button onClick={() => void load(day)} disabled={/中$/.test(status)} className="tile press py-3 text-[16px]">
            日報作成{pending ? `（確認待ち ${pending}件）` : ""}
          </button>
          <button onClick={() => void load(day, true)} disabled={!data || /中$/.test(status)} className="tile tile-off press px-4 py-3 text-[14px]">
            再集計
          </button>
        </div>
        <p className="text-[13px] text-label2">
          状態：<b className={status === "取得エラー" ? "text-ios-red" : status === "確認待ち" ? "text-ios-orange" : "text-label"}>{status === "確認待ち" ? `確認待ち（残り${pending}件）` : status}</b>
          {data && ` · データ取得 ${time(data.fetchedAt)}（アプリの最新データ）`}
        </p>
      </section>

      {error && (
        <div className="rounded-2xl bg-ios-red/10 p-4 text-[14px] text-ios-red">
          <p className="font-semibold">【取得エラー】</p>
          <p>{error}</p>
          <p className="mt-1 text-label2">通信状況を確認して「日報作成」をもう一度押してください。続く場合はこの文面を送ってください。</p>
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

      {r && r.notes.length > 0 && (
        <div className="rounded-2xl bg-fill/[0.1] p-3 text-[13px] text-label2">
          {r.notes.map((n) => <p key={n}>【注意】{n}</p>)}
        </div>
      )}

      {/* 日報・月報 */}
      {r && (
        <section className="space-y-3">
          <div className="flex gap-1 rounded-full bg-fill/[0.12] p-1">
            {(["日報", "月報"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`press flex-1 rounded-full py-1.5 text-[14px] font-semibold ${tab === t ? "bg-surface text-label shadow-sm" : "text-label2"}`}>
                {t}
              </button>
            ))}
          </div>
          <pre className={`card whitespace-pre-wrap p-4 font-sans text-[15px] leading-relaxed ${ready ? "" : "opacity-60"}`}>{tab === "日報" ? r.dailyText : r.monthlyText}</pre>
          {!ready && <p className="px-1 text-[13px] text-ios-orange">確認事項に回答すると完成版になり、コピーできます（今の表示は仮の数字です）</p>}
          <div className="grid grid-cols-3 gap-2">
            <button disabled={!ready} onClick={() => void copy(r.dailyText, "日報")} className="tile press py-2.5 text-[14px]">日報コピー</button>
            <button disabled={!ready} onClick={() => void copy(r.monthlyText, "月報")} className="tile press py-2.5 text-[14px]">月報コピー</button>
            <button disabled={!ready} onClick={() => void copy(`${r.dailyText}\n${SEP}\n${r.monthlyText}`, "日報と月報")} className="tile press py-2.5 text-[14px]" style={{ "--c": "var(--green)" } as React.CSSProperties}>
              一括コピー
            </button>
          </div>

          {/* 根拠 */}
          <Collapsible title={`数字の根拠（${tab}）`} open={!!open.basis} onToggle={() => setOpen((o) => ({ ...o, basis: !o.basis }))}>
            <Basis p={tab === "日報" ? r.daily : r.month} />
            {tab === "月報" && (
              <div className="card mt-2 space-y-1 p-3 text-[13px]">
                <p className="font-semibold text-label2">KPIの分子 / 分母（先月 → 今月）</p>
                {r.kpi.map((k) => (
                  <p key={k.label}>
                    {k.label}：{k.prev.num}/{k.prev.den} → {k.cur.num}/{k.cur.den}
                  </p>
                ))}
                <p className="text-label3">面談率＝一次実施÷有効応募／通過率＝OB設置÷確定一次設置／来社率＝(アンクロ＋クローズ＋検討＋未決)÷OB設置／クローズ率＝クローズ÷来社／スタート率＝スタート÷クローズ</p>
              </div>
            )}
          </Collapsible>

          {/* 履歴 */}
          <Collapsible title={`保存した履歴（${data!.runs.length}件）`} open={!!open.runs} onToggle={() => setOpen((o) => ({ ...o, runs: !o.runs }))}>
            <div className="card divide-y divide-sep/20">
              {data!.runs.length === 0 && <p className="p-3 text-[13px] text-label2">まだありません（完成すると自動で保存されます）</p>}
              {data!.runs.map((x) => (
                <details key={x.id} className="p-3 text-[13px]">
                  <summary className="cursor-pointer">
                    {time(x.created_at)} · {x.status}
                    {x.pending ? `（${x.pending}件）` : ""} {x.auto ? "· 自動" : ""}
                  </summary>
                  {x.error && <p className="mt-1 text-ios-red">{x.error}</p>}
                  {x.daily && <pre className="mt-2 whitespace-pre-wrap font-sans">{`${x.daily}\n${SEP}\n${x.monthly}`}</pre>}
                </details>
              ))}
            </div>
          </Collapsible>

          <Collapsible title="集計の設定" open={!!open.set} onToggle={() => setOpen((o) => ({ ...o, set: !o.set }))}>
            <SettingsForm data={data!} onSaved={() => void load(day, true)} />
          </Collapsible>
        </section>
      )}
    </div>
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

function Basis({ p }: { p: Period }) {
  const groups: [string, Item[]][] = [
    ["応募", p.apply.応募],
    ["有効応募", p.apply.有効],
    ["OB設置", p.apply.OB設置],
    ["確定一次面談設置", p.firstSet],
    ["一次面談実施", p.firstDone],
    ...Object.entries(p.first).map(([k, v]) => [`一次：${k}`, v] as [string, Item[]]),
    ...Object.entries(p.ob).map(([k, v]) => [`OB：${k}`, v] as [string, Item[]]),
    ["スタート", p.start],
  ];
  return (
    <div className="card divide-y divide-sep/20">
      {groups.map(([label, items]) => (
        <details key={label} className="p-3">
          <summary className="cursor-pointer text-[14px]">
            {label}：<b>{items.length}</b>
          </summary>
          <ul className="mt-2 space-y-1">
            {items.map((it, i) => (
              <li key={it.id + i} className="text-[13px]">
                <Link href={`/applicants/${it.id}`} className="text-accent">
                  {it.name}
                </Link>
                <span className="text-label2"> · {it.src} · {it.note}</span>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

function SettingsForm({ data, onSaved }: { data: Data; onSaved: () => void }) {
  const [s, setS] = useState<ReportSettings>(data.settings);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const companies = s.companies ?? data.companies;
  async function save() {
    setBusy(true);
    setErr("");
    const r = await fetch("/api/report/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) })
      .then((x) => x.json())
      .catch(() => ({ error: "通信できませんでした" }));
    setBusy(false);
    if (r.error) return setErr(r.error);
    onSaved();
  }
  return (
    <div className="card space-y-3 p-4 text-[14px]">
      <label className="flex items-center justify-between gap-2">
        <span>有効応募の年齢</span>
        <span className="flex items-center gap-2">
          <select value={s.ageMax == null ? "" : String(s.ageMax)} onChange={(e) => setS({ ...s, ageMax: e.target.value ? +e.target.value : null })} className="field w-auto">
            <option value="">年齢で分けない</option>
            {[29, 30, 34, 35, 39, 40, 44, 49].map((n) => (
              <option key={n} value={n}>
                {n}歳以下
              </option>
            ))}
          </select>
        </span>
      </label>
      <p className="text-[12px] text-label3">過去の日報と比べるための集計区分です。応募者を不採用にしたり選考から外したりはしません。</p>
      <div>
        <p className="mb-1">集計する会社</p>
        <div className="flex flex-wrap gap-1.5">
          {data.companies.map((c) => {
            const on = companies.includes(c);
            return (
              <button
                key={c}
                onClick={() => {
                  const next = on ? companies.filter((x) => x !== c) : [...companies, c];
                  setS({ ...s, companies: next.length === data.companies.length ? null : next });
                }}
                className={`press rounded-full px-3 py-1 text-[13px] font-semibold ${on ? "bg-accent text-white" : "bg-fill/[0.12] text-label2"}`}
              >
                {c}
              </button>
            );
          })}
        </div>
      </div>
      <label className="flex items-center justify-between">
        <span>WantedlyのOB設置を一次実施・通過として数える</span>
        <input type="checkbox" checked={s.wantedlyObAsFirst} onChange={(e) => setS({ ...s, wantedlyObAsFirst: e.target.checked })} />
      </label>
      {data.areas.length > 0 && (
        <div className="space-y-1">
          <p>東京・大阪以外の地域の振り分け</p>
          {data.areas.map((a) => (
            <label key={a} className="flex items-center justify-between">
              <span className="text-label2">{a}</span>
              <select value={s.areaMap[a] ?? "不明"} onChange={(e) => setS({ ...s, areaMap: { ...s.areaMap, [a]: e.target.value as "東京" | "大阪" | "不明" } })} className="field w-auto">
                {["東京", "大阪", "不明"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      {err && <p className="text-ios-red">{err}</p>}
      <button onClick={() => void save()} disabled={busy} className="tile press w-full py-2.5 text-[15px]">
        {busy ? "保存中…" : "設定を保存して再集計"}
      </button>
    </div>
  );
}
