"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { AgeGender, Busy, Co, Icon, PageHeader, useDone, useUndo } from "@/components/ui";
import SwipeRow from "@/components/SwipeRow";
import { ImeInput } from "@/components/ImeInput";
import TimePick from "@/components/TimePick";
import { supabase, type Applicant } from "@/lib/supabase";
import { ttNote, ttTitle } from "@/lib/messages";
import { TEMP_STYLE, fmt, logCall, syncEntryToCalls, tempOf, type Call, type Temp } from "@/lib/calls";
import { enablePush, pushState } from "@/lib/push-client";

const COLS =
  "id,name_kanji,name_kana,age,gender,phone,apply_date,created_at,source,job_title,desired_job,location,company,email,address,residence,job,current_status,days_per_week,other_applications,start_available,memo,next_call_at,sms_talked,in_call,active,temp_manual";
const PENDING = "call-pending"; // 発信ボタンを押した人（戻ってきたら結果を聞く）

type Row = { a: Applicant; calls: Call[]; temp: Temp; why: string; rusu: number };

export default function CallsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<Temp | "all">("all");
  const [sheet, setSheet] = useState<Row | null>(null);
  const [push, setPush] = useState<string>("");

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("applicants")
      .select(COLS)
      .eq("in_call", true)
      .eq("active", true)
      .is("archived_at", null) // 応募管理でアーカイブした人は出さない（連動）
      .or("pass_first.is.null,pass_first.eq.false") // 一次通過・辞退の人は出さない
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) return setErr(error.message);
    const list = (data ?? []) as unknown as Applicant[];
    const ids = list.map((a) => a.id);
    const calls: Call[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const { data: c } = await supabase.from("calls").select("*").in("applicant_id", ids.slice(i, i + 100)).order("at", { ascending: false });
      calls.push(...((c ?? []) as Call[]));
    }
    const now = Date.now();
    setRows(
      list.map((a) => {
        const cs = calls.filter((c) => c.applicant_id === a.id);
        return { a, calls: cs, ...tempOf(a, cs, now), rusu: cs.filter((c) => c.result === "留守").length };
      })
    );
    setErr(null);
  }, []);

  useEffect(() => {
    load();
    // 応募管理にいて対応中にいない人を入れる（入れた人がいたら読み直す）
    syncEntryToCalls().then((n) => {
      if (n) load();
    });
    setPush(pushState());
    // 電話から戻ってきたら結果を聞く
    const back = () => {
      if (document.visibilityState !== "visible") return;
      load();
      try {
        const p = JSON.parse(localStorage.getItem(PENDING) ?? "null") as { id: string; t: number } | null;
        if (p && Date.now() - p.t < 60 * 60000) {
          localStorage.removeItem(PENDING);
          setSheet((s) => s ?? ({ a: { id: p.id } } as Row));
        }
      } catch {}
    };
    document.addEventListener("visibilitychange", back);
    back();
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  // 左スライドで対応中から外す（元に戻せる）
  const undo = useUndo();
  const archive = async (r: Row) => {
    const { a } = r;
    setRows((rs) => rs?.filter((x) => x.a.id !== a.id) ?? rs);
    // 応募管理からも消す（アーカイブと連動）
    const { error } = await supabase.from("applicants").update({ in_call: false, next_call_at: null, archived_at: new Date().toISOString() }).eq("id", a.id);
    if (error) {
      alert(error.message);
      return load();
    }
    await logCall(a.id, "外す");
    undo.show(`${a.name_kanji || a.name_kana || ""}を外しました`, async () => {
      await supabase.from("applicants").update({ in_call: true, next_call_at: a.next_call_at, archived_at: null }).eq("id", a.id);
      load();
    });
  };

  // 「発信」で戻ってきたときはidだけなので、読み込んだ行に差し替える
  const sheetRow = sheet && rows ? rows.find((r) => r.a.id === sheet.a.id) ?? null : null;

  const { scheduled, toCall, counts } = useMemo(() => {
    const order: Temp[] = ["熱い", "普通", "微妙"];
    const all = rows ?? [];
    const counts = Object.fromEntries(order.map((t) => [t, all.filter((r) => r.temp === t).length])) as Record<Temp, number>;
    const shown = all.filter((r) => filter === "all" || r.temp === filter);
    return {
      counts,
      scheduled: shown.filter((r) => r.a.next_call_at).sort((x, y) => +new Date(x.a.next_call_at!) - +new Date(y.a.next_call_at!)),
      toCall: shown
        .filter((r) => !r.a.next_call_at)
        .sort((x, y) => order.indexOf(x.temp) - order.indexOf(y.temp) || x.rusu - y.rusu || +new Date(y.a.created_at) - +new Date(x.a.created_at)),
    };
  }, [rows, filter]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="対応中"
        right={
          push !== "on" && push !== "unsupported" ? (
            <button
              onClick={async () => setPush(await enablePush())}
              className="btn-glass px-3 py-1 text-[13px]"
            >
              {Icon.bell("h-4 w-4")}
              通知をオン
            </button>
          ) : null
        }
      />
      {push === "denied" && <p className="text-[13px] text-ios-red">通知が許可されていません。iPhoneの設定 → 通知 から許可してください</p>}
      {push === "unsupported" && (
        <p className="text-[13px] text-label2">通知を使うには、Safariの共有ボタン →「ホーム画面に追加」から開いてください</p>
      )}

      {/* 温度感で絞り込み */}
      <div className="flex gap-2">
        {(["all", "熱い", "普通", "微妙"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setFilter(t)}
            className={`press flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium ${
              filter === t ? "bg-label text-bg" : "bg-fill/[0.12] text-label"
            }`}
          >
            {t !== "all" && <span className={`h-2 w-2 rounded-full ${TEMP_STYLE[t].dot}`} />}
            {t === "all" ? `すべて ${rows?.length ?? ""}` : `${t} ${counts[t] ?? ""}`}
          </button>
        ))}
      </div>

      {err && <p className="rounded-2xl bg-ios-red/10 px-4 py-2.5 text-[14px] text-ios-red">{err}</p>}
      {!rows && !err && <p className="py-6 text-center text-label3">読み込み中…</p>}

      {undo.node}
      {scheduled.length > 0 && <Section title="時節" rows={scheduled} onOpen={setSheet} onArchive={archive} />}
      {toCall.length > 0 && <Section title="時節なし" rows={toCall} onOpen={setSheet} onArchive={archive} />}
      {rows && !scheduled.length && !toCall.length && <p className="py-6 text-center text-[15px] text-label3">対応中の人はいません</p>}

      {sheetRow &&
        createPortal(
          <ResultSheet
            r={sheetRow}
            onClose={() => setSheet(null)}
            onSaved={load}
            onDone={() => {
              setSheet(null);
              load();
            }}
          />,
          document.body
        )}
    </div>
  );
}

function Section({ title, rows, onOpen, onArchive }: { title: string; rows: Row[]; onOpen: (r: Row) => void; onArchive: (r: Row) => void }) {
  return (
    <section>
      <h2 className="mb-1.5 px-1 text-[13px] font-semibold text-label2">{title}</h2>
      <ul className="card">
        {rows.map((r) => (
          <SwipeRow key={r.a.id} className="row" onAction={() => onArchive(r)} label="外す">
            <CallRow r={r} onOpen={() => onOpen(r)} />
          </SwipeRow>
        ))}
      </ul>
    </section>
  );
}

function CallRow({ r, onOpen }: { r: Row; onOpen: () => void }) {
  const { a } = r;
  const at = a.next_call_at ? new Date(a.next_call_at).getTime() : 0;
  const late = at && at < Date.now();
  const soon = at && !late && at - Date.now() < 10 * 60000;
  const last = r.calls[0];
  return (
    <div className="flex items-center gap-3 py-2.5 pl-3 pr-3">
      {/* 温度感を押すと結果・温度の記録、名前を押すと詳細 */}
      <button onClick={onOpen} aria-label="記録" className={`press shrink-0 rounded-md px-1.5 py-1 text-[11px] font-bold ${TEMP_STYLE[r.temp].chip}`}>
        {r.temp}
      </button>
      <Link href={`/calls/${a.id}`} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-medium">
            {a.name_kanji || a.name_kana}
            <AgeGender age={a.age} gender={a.gender} />
          </span>
          <span className="block truncate text-[12px] text-label2">
            <Co a={a} className="mr-1" />
            {a.next_call_at ? (
              <span className={`font-semibold ${late ? "text-ios-red" : soon ? "text-ios-orange" : "text-accent"}`}>
                時節 {fmt(a.next_call_at)}
                {late ? "（過ぎています）" : ""}
              </span>
            ) : (
              r.why
            )}
            {r.rusu > 0 && ` · 留守${r.rusu}`}
            {last && ` · 最終 ${fmt(last.at)}`}
          </span>
        </span>
      </Link>
      <button onClick={onOpen} className="press shrink-0 rounded-full bg-fill/[0.12] px-3 py-2 text-[13px] font-semibold text-accent">
        記録
      </button>
      <a
        href={`tel:${(a.phone ?? "").replace(/[^\d+]/g, "")}`}
        onClick={() => {
          try {
            localStorage.setItem(PENDING, JSON.stringify({ id: a.id, t: Date.now() }));
          } catch {}
        }}
        aria-label="発信"
        className={`press flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${a.phone ? "bg-ios-green" : "pointer-events-none bg-label3"}`}
      >
        {Icon.phone("h-5 w-5")}
      </a>
    </div>
  );
}

// ===== かけ終わったら：結果を1タップで =====
const pad = (n: number) => String(n).padStart(2, "0");
function localIso(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function ResultSheet({ r, onClose, onDone, onSaved }: { r: Row; onClose: () => void; onDone: () => void; onSaved: () => Promise<unknown> }) {
  const { a } = r;
  const [mode, setMode] = useState<"" | "時節" | "繋がった">("");
  const [at, setAt] = useState(() => localIso(new Date(Math.ceil((Date.now() + 3600000) / 600000) * 600000)));
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // どのボタンを押したか（そのボタンだけ くるくる→✓）
  const [act, setAct] = useState("");
  const [done, flash] = useDone();
  const st = (k: string) => ({ busy: busy && act === k, done: done && act === k });
  const ab = (k: string) => (busy || done) && act === k;
  const lock = busy || done;

  async function run(fn: () => Promise<unknown>, key = "") {
    setBusy(true);
    setAct(key);
    setErr(null);
    try {
      await fn();
      setBusy(false);
      await flash(); // ✓を見せてから閉じる
      onDone();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
      setAct("");
    }
  }
  const upd = async (p: Partial<Applicant>) => {
    const { error } = await supabase.from("applicants").update(p).eq("id", a.id);
    if (error) throw new Error(error.message);
  };
  // メモだけ残す（閉じたときも、書きかけがあれば自動で保存）
  const saveMemo = async () => {
    if (!memo.trim()) return;
    const { error } = await logCall(a.id, "メモ", memo);
    if (error) return setErr(error.message);
    setMemo("");
    await onSaved();
  };
  const close = async () => {
    if (memo.trim()) await saveMemo();
    onClose();
  };

  const rusu = () => run(async () => {
    await logCall(a.id, "留守", memo);
    // 時節の時間にかけて留守なら、時節は外す（また組み直す）
    if (a.next_call_at && new Date(a.next_call_at).getTime() < Date.now() + 10 * 60000) await upd({ next_call_at: null });
  }, "留守");
  const jisetsu = (d: Date) => run(async () => {
    await upd({ next_call_at: d.toISOString(), call_notified_at: null });
    await logCall(a.id, "時節", `${fmt(d.toISOString())}${memo ? ` / ${memo}` : ""}`);
  }, "時節");
  const sms = () => run(async () => {
    await upd({ sms_talked: true });
    await logCall(a.id, "SMS", memo);
  }, "SMS");
  const ng = () => run(async () => {
    await upd({ active: false, end_type: "不採用", dropout_reason: "対象外", in_call: false, next_call_at: null });
    await logCall(a.id, "対象外", memo);
  }, "対象外");
  // 状態は変えずに一覧から外すだけ
  const off = () => run(async () => {
    await upd({ in_call: false, next_call_at: null, archived_at: new Date().toISOString() }); // 応募管理からも消す（連動）
    await logCall(a.id, "外す", memo);
  }, "外す");
  // 繋がった：一次の日時をTimeTreeに入れて、採用管理へ
  const first = () => run(async () => {
    const start = new Date(at).getTime();
    const res = await fetch("/api/timetree/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ title: ttTitle(a as never), note: ttNote(a as never), start, minutes: 10 }] }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.results?.[0]?.ok) throw new Error(`TimeTree失敗: ${j.error ?? j.results?.[0]?.error ?? ""}`);
    await upd({ first_at: new Date(start).toISOString(), in_call: false, next_call_at: null });
    await logCall(a.id, "繋がった", `一次 ${fmt(new Date(start).toISOString())}${memo ? ` / ${memo}` : ""}`);
  }, "決定");

  const big = "press flex flex-col items-center justify-center gap-0.5 rounded-2xl py-3 text-[15px] font-semibold text-white disabled:opacity-50";
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <button aria-label="閉じる" onClick={close} className="animate-fade-in absolute inset-0 bg-black/30" />
      <div className="glass animate-sheet-up relative w-full max-w-md space-y-3 rounded-2.5xl p-4">
        <div className="flex items-center gap-2">
          <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${TEMP_STYLE[r.temp].chip}`}>{r.temp}</span>
          <Link href={`/calls/${a.id}`} className="min-w-0 flex-1 truncate text-[17px] font-semibold">
            {a.name_kanji || a.name_kana}
            <AgeGender age={a.age} gender={a.gender} />
            <Co a={a} />
          </Link>
          <button onClick={close} className="text-[15px] text-accent">
            閉じる
          </button>
        </div>
        <p className="-mt-1 text-[12px] text-label2">
          {r.why}
          {r.rusu > 0 && ` · 留守${r.rusu}回`}
          {r.calls[0] && ` · 最終 ${fmt(r.calls[0].at)} ${r.calls[0].result}`}
        </p>

        {/* 温度感を手で選ぶ（もう一度押すと自動に戻す） */}
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-label2">温度感</span>
          {(["熱い", "普通", "微妙"] as const).map((t) => (
            <button
              key={t}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await upd({ temp_manual: a.temp_manual === t ? null : t }).catch((e) => setErr(e.message));
                await onSaved();
                setBusy(false);
              }}
              className={`press rounded-full px-3 py-1 text-[13px] font-semibold ${
                a.temp_manual === t ? TEMP_STYLE[t].chip : r.temp === t ? "bg-fill/[0.2] text-label" : "bg-fill/[0.08] text-label2"
              }`}
            >
              {t}
            </button>
          ))}
          <span className="text-[11px] text-label3">{a.temp_manual ? "手動" : "自動"}</span>
        </div>

        {mode === "" && (
          <div className="grid grid-cols-2 gap-2">
            <button disabled={lock} aria-busy={ab("留守")} onClick={rusu} className={`${big} bg-ios-orange`}>
              <Busy col {...st("留守")}>
                留守
                <span className="text-[11px] font-normal opacity-90">{r.rusu + 1}回目</span>
              </Busy>
            </button>
            <button disabled={lock} onClick={() => setMode("時節")} className={`${big} bg-accent`}>
              時節
              <span className="text-[11px] font-normal opacity-90">次にかける日時</span>
            </button>
            <button disabled={lock} onClick={() => setMode("繋がった")} className={`${big} bg-ios-green`}>
              繋がった
              <span className="text-[11px] font-normal opacity-90">一次を入れる</span>
            </button>
            <button disabled={lock} aria-busy={ab("SMS")} onClick={sms} className={`${big} bg-[#8e44ec]`}>
              <Busy col {...st("SMS")}>
                SMSやり取り
                <span className="text-[11px] font-normal opacity-90">{a.sms_talked ? "記録済み" : "返信があった"}</span>
              </Busy>
            </button>
            <button disabled={lock} aria-busy={ab("対象外")} onClick={ng} className="press rounded-2xl bg-fill/[0.12] py-2.5 text-[15px] font-semibold text-ios-red disabled:opacity-50">
              <Busy {...st("対象外")}>対象外</Busy>
            </button>
            <button disabled={lock} aria-busy={ab("外す")} onClick={off} className="press rounded-2xl bg-fill/[0.12] py-2.5 text-[15px] font-semibold text-label disabled:opacity-50">
              <Busy {...st("外す")}>対応中から外す</Busy>
            </button>
          </div>
        )}

        {mode === "時節" && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <TimePick value={at} onChange={setAt} />
              <button disabled={lock || !at} aria-busy={ab("時節")} onClick={() => jisetsu(new Date(at))} className="btn-primary px-4 py-2">
                <Busy {...st("時節")}>決定</Busy>
              </button>
            </div>
          </div>
        )}

        {mode === "繋がった" && (
          <div className="space-y-2">
            <p className="text-[13px] text-label2">一次の日時（TimeTreeに入れて、採用管理へ移します）</p>
            <div className="flex items-center gap-2">
              <TimePick value={at} onChange={setAt} />
              <button disabled={lock || !at} aria-busy={ab("決定")} onClick={first} className="btn bg-ios-green px-4 py-2 text-white">
                <Busy {...st("決定")}>決定</Busy>
              </button>
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <ImeInput
            value={memo}
            onValue={setMemo}
            placeholder="メモ（任意）"
            className="min-w-0 flex-1 rounded-xl bg-fill/[0.12] px-3 py-2 text-[15px] outline-none placeholder:text-label3"
          />
          {memo.trim() && (
            <button disabled={busy} onClick={saveMemo} className="btn-primary shrink-0 px-4 py-2">
              保存
            </button>
          )}
        </div>
        {mode && (
          <button onClick={() => setMode("")} className="w-full text-center text-[14px] text-accent">
            戻る
          </button>
        )}
        {err && <p className="text-[13px] text-ios-red">{err}</p>}

        {r.calls.length > 0 && (
          <ul className="max-h-32 space-y-0.5 overflow-y-auto text-[12px] text-label2">
            {r.calls.map((c) => (
              <li key={c.id}>
                {fmt(c.at)} {c.result}
                {c.memo ? ` · ${c.memo}` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
