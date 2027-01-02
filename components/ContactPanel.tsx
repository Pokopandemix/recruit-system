"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabase, type Applicant } from "@/lib/supabase";
import { ttNote, ttTitle } from "@/lib/messages";
import { daysSinceApply, fmt, logCall, type Call } from "@/lib/calls";
import { ImeInput } from "@/components/ImeInput";
import TimePick from "@/components/TimePick";
import { Busy, useDone } from "@/components/ui";
import { garaGet, garaNext, garaPos, garaSet } from "@/lib/gara";

const pad = (n: number) => String(n).padStart(2, "0");
const localIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const slot = (ms: number) => localIso(new Date(Math.ceil(ms / 600000) * 600000)); // 10分刻み

const COLOR: Record<string, string> = {
  留守: "text-ios-orange",
  時節: "text-accent",
  繋がった: "text-ios-green",
  SMS: "text-ios-purple",
  対象外: "text-ios-red",
};

// 電話の記録（留守・時節・SMS返信・繋がった）と、一次面談の登録をまとめたもの
// 対応中の「記録」でやっていたことは全部ここでできる
export default function ContactPanel({
  a,
  onPatch,
  onMsg,
}: {
  a: Applicant;
  onPatch: (p: Partial<Applicant>) => void;
  onMsg: (m: string) => void;
}) {
  const [calls, setCalls] = useState<Call[]>([]);
  const [mode, setMode] = useState<"" | "時節" | "一次">("");
  const [at, setAt] = useState("");
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState("");
  const [done, flash] = useDone(900);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const router = useRouter();
  const fromCalls = (usePathname() ?? "").startsWith("/calls/"); // 対応中から開いたときは、留守を押したらすぐ一覧へ戻る

  const loadCalls = async () => {
    const { data } = await supabase.from("calls").select("*").eq("applicant_id", a.id).order("at", { ascending: false });
    setCalls((data ?? []) as Call[]);
  };
  useEffect(() => {
    void loadCalls();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id]);

  const rusu = calls.filter((c) => c.result === "留守").length;
  const calling = a.active && !a.pass_first; // 一次通過前の進行中の人だけ電話の記録を出す

  const upd = async (p: Partial<Applicant>) => {
    const { error } = await supabase.from("applicants").update(p).eq("id", a.id);
    if (error) throw new Error(error.message);
    onPatch(p);
  };
  async function run(key: string, fn: () => Promise<string>) {
    setBusy(key);
    setErr(null);
    try {
      const msg = await fn();
      setMemo("");
      await loadCalls();
      setBusy("");
      setMode("");
      onMsg(msg);
      await flash();
    } catch (e) {
      setErr((e as Error).message);
      setBusy("");
    }
  }

  const rusuSave = async () => {
    await logCall(a.id, "留守", memo);
    // 時節の時間にかけて留守なら、時節は外す（また組み直す）
    if (a.next_call_at && new Date(a.next_call_at).getTime() < Date.now() + 10 * 60000) await upd({ next_call_at: null });
    return `留守を記録しました（${rusu + 1}回目）`;
  };
  const doRusu = async () => {
    if (!fromCalls) return run("留守", rusuSave);
    setBusy("留守");
    setErr(null);
    try {
      onMsg(await rusuSave());
      goNext();
    } catch (e) {
      setErr((e as Error).message);
      setBusy("");
    }
  };
  // ガラ回し中なら次の人へ、終わったら（ガラ回しでなければ）一覧へ
  const [pos, setPos] = useState<{ i: number; n: number } | null>(null);
  useEffect(() => setPos(fromCalls ? garaPos(a.id) : null), [a.id, fromCalls]);
  const goNext = () => {
    const next = pos ? garaNext(a.id) : null;
    if (next) return router.replace(`/calls/${next}`);
    if (pos) {
      garaSet(null);
      onMsg("ガラ回しが終わりました");
    }
    router.replace("/calls");
  };
  const stopGara = () => {
    garaSet(null);
    setPos(null);
  };
  const nextName = pos ? garaGet()?.names[garaNext(a.id) ?? ""] : "";

  const doJisetsu = () =>
    run("時節", async () => {
      const d = new Date(at);
      await upd({ next_call_at: d.toISOString(), call_notified_at: null, in_call: true });
      await logCall(a.id, "時節", `${fmt(d.toISOString())}${memo ? ` / ${memo}` : ""}`);
      return `時節を ${fmt(d.toISOString())} に登録しました`;
    });
  const doSms = () =>
    run("SMS", async () => {
      await upd({ sms_talked: true });
      await logCall(a.id, "SMS", memo);
      return "SMSのやり取りを記録しました";
    });
  // 繋がった：一次の日時をTimeTreeに入れる（対応中から採用管理へ）
  const doFirst = () =>
    run("一次", async () => {
      const start = new Date(at).getTime();
      const res = await fetch("/api/timetree/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [{ title: ttTitle(a as never), note: ttNote(a as never), start, minutes: 10 }] }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.results?.[0]?.ok) throw new Error(`TimeTree失敗: ${j.error ?? j.results?.[0]?.error ?? ""}`);
      const iso = new Date(start).toISOString();
      await upd({ first_at: iso, in_call: false, next_call_at: null });
      await logCall(a.id, "繋がった", `一次 ${fmt(iso)}${memo ? ` / ${memo}` : ""}`);
      return `一次面談 ${fmt(iso)} をTimeTreeに入れました`;
    });
  const saveMemo = () =>
    run("メモ", async () => {
      await logCall(a.id, "メモ", memo);
      return "メモを残しました";
    });

  const open = (m: "時節" | "一次") => {
    if (mode === m) return setMode("");
    setAt(m === "時節" ? slot(Date.now() + 3600000) : slot(Date.now()));
    setMode(m);
  };

  const shown = all ? calls : calls.slice(0, 3);
  const lock = !!busy || done;

  return (
    <div className="space-y-2.5">
      {pos && (
        <div className="flex items-center gap-2 rounded-xl bg-ios-orange/12 px-3 py-2 text-[13px]">
          <span className="font-semibold text-ios-orange">ガラ回し {pos.i}/{pos.n}</span>
          <span className="min-w-0 flex-1 truncate text-label2">{nextName ? `次：${nextName}` : "この人で最後"}</span>
          <button type="button" onClick={goNext} className="font-semibold text-accent">
            {nextName ? "次へ" : "終える"}
          </button>
          <button type="button" onClick={stopGara} className="text-label3">
            やめる
          </button>
        </div>
      )}
      {calling && (
        <>
          <div className="flex items-baseline gap-2">
            <p className="text-[12px] font-semibold text-label2">コール</p>
            <p className="min-w-0 truncate text-[12px] text-label3">
              応募から{daysSinceApply(a)}日{rusu > 0 && ` · 留守${rusu}回`}
              {a.next_call_at && ` · 時節 ${fmt(a.next_call_at)}`}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button disabled={lock} aria-busy={busy === "留守"} onClick={doRusu} className="tile press" style={{ "--c": "var(--orange)" } as React.CSSProperties}>
              <Busy col busy={busy === "留守"}>
                留守
                <span className="tile-sub">{rusu + 1}回目</span>
              </Busy>
            </button>
            <button
              disabled={lock}
              onClick={() => open("時節")}
              className="tile press"
              style={{ "--c": "var(--accent)" } as React.CSSProperties}
            >
              時節
              <span className="tile-sub">{a.next_call_at ? fmt(a.next_call_at) : "次にかける日時"}</span>
            </button>
            <button
              disabled={lock}
              aria-busy={busy === "SMS"}
              onClick={doSms}
              className="tile press"
              style={{ "--c": "var(--purple)" } as React.CSSProperties}
            >
              <Busy col busy={busy === "SMS"}>
                SMS返信
                <span className="tile-sub">{a.sms_talked ? "やり取りあり" : "返信があった"}</span>
              </Busy>
            </button>
          </div>
          {mode === "時節" && (
            <div className="animate-fade-up flex items-center gap-2">
              <TimePick value={at} onChange={setAt} />
              <button disabled={lock || !at} aria-busy={busy === "時節"} onClick={doJisetsu} className="btn-primary px-4 py-2">
                <Busy busy={busy === "時節"}>登録</Busy>
              </button>
            </div>
          )}

          {/* 繋がった → 一次面談をTimeTreeへ（一次の日時がまだの人） */}
          {!a.first_at && (
            <>
              <button
                disabled={lock}
                onClick={() => open("一次")}
                className="tile press w-full"
                style={{ "--c": "var(--green)" } as React.CSSProperties}
              >
                繋がった
                <span className="tile-sub">一次面談をTimeTreeに入れる</span>
              </button>
              {mode === "一次" && (
                <div className="animate-fade-up space-y-1">
                  <div className="flex items-center gap-2">
                    <TimePick value={at} onChange={setAt} />
                    <button
                      disabled={lock || !at}
                      aria-busy={busy === "一次"}
                      onClick={doFirst}
                      className="btn shrink-0 bg-ios-green px-4 py-2 text-white"
                    >
                      <Busy busy={busy === "一次"}>入れる</Busy>
                    </button>
                  </div>
                  <p className="px-1 text-[12px] text-label3">一次の日時（グレー・10分）。電話でそのまま一次をするなら今の時刻のままでOK</p>
                </div>
              )}
            </>
          )}

          <div className="flex gap-2">
            <ImeInput value={memo} onValue={setMemo} placeholder="コールのメモ（任意）" className="field min-w-0 flex-1" />
            {memo.trim() && (
              <button disabled={lock} onClick={saveMemo} className="btn-tinted shrink-0 px-3 py-1.5 text-[14px]">
                残す
              </button>
            )}
          </div>
        </>
      )}

      {a.first_at && !a.pass_first && (
        <p className="flex items-center gap-1.5 px-1 text-[13px] text-label2">
          <span className="h-1.5 w-1.5 rounded-full bg-label3" />
          一次面談 {fmt(a.first_at)}
        </p>
      )}

      {err && <p className="text-[13px] text-ios-red">{err}</p>}

      {calls.length > 0 && (
        <ul className="space-y-0.5 rounded-xl bg-fill/[0.06] px-3 py-2 text-[12px]">
          {shown.map((c) => (
            <li key={c.id} className="flex gap-2">
              <span className="shrink-0 tabular-nums text-label3">{fmt(c.at)}</span>
              <span className={`shrink-0 font-semibold ${COLOR[c.result] ?? "text-label2"}`}>{c.result}</span>
              {c.memo && <span className="min-w-0 truncate text-label2">{c.memo}</span>}
            </li>
          ))}
          {calls.length > 3 && (
            <li>
              <button onClick={() => setAll((v) => !v)} className="text-accent">
                {all ? "閉じる" : `コール履歴をすべて表示（${calls.length}件）`}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
