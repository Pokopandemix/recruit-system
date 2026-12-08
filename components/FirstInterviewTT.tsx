"use client";

import { useState } from "react";
import type { Applicant } from "@/lib/supabase";
import { ttNote, ttTitle } from "@/lib/messages";
import { Busy, Icon, useDone } from "@/components/ui";

// 次の10分刻み（端末の時刻）を datetime-local の形で
function nextSlot(): string {
  const d = new Date(Math.ceil(Date.now() / 600000) * 600000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const label = (iso: string) => {
  const [, m, d, hm] = iso.match(/^\d{4}-(\d{2})-(\d{2})T(\d{2}:\d{2})/) ?? [];
  return m ? `${Number(m)}/${Number(d)} ${hm}` : iso;
};

// アプリに入っている人を、一次面談としてTimeTreeに登録（グレー・10分）
export default function FirstInterviewTT({ a, onDone }: { a: Applicant; onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(nextSlot);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [ok, flash] = useDone();

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/timetree/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [{ title: ttTitle(a as never), note: ttNote(a as never), start: new Date(`${at}:00+09:00`).getTime(), minutes: 10 }],
        }),
      });
      const j = await res.json().catch(() => ({}));
      const r = j.results?.[0];
      if (!res.ok || !r?.ok) throw new Error(j.error ?? r?.error ?? "登録に失敗しました");
      setBusy(false);
      await flash(); // ✓を見せてから閉じる
      setDone(label(at));
      setOpen(false);
      onDone(`TimeTreeに一次面談を登録しました（${label(at)}）`);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <>
      <button
        onClick={() => {
          setAt(nextSlot());
          setErr(null);
          setOpen(true);
        }}
        className="press mt-2 flex w-full items-center gap-3 rounded-xl bg-fill/[0.08] px-3 py-2.5 text-left hl"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-label3/80 text-white">{Icon.calendar()}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] text-label">一次面談をTimeTreeに入れる</span>
          {done && <span className="block text-[12px] text-ios-green">登録済み · {done}</span>}
        </span>
        <span className="text-label3">{Icon.chevron()}</span>
      </button>

      {open && (
        <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <button aria-label="閉じる" onClick={() => !busy && setOpen(false)} className="animate-fade-in absolute inset-0 bg-black/30" />
          <div className="animate-sheet-up relative w-full max-w-md space-y-2">
            <div className="glass overflow-hidden rounded-2.5xl">
              <div className="px-4 pb-2 pt-4 text-center">
                <p className="text-[13px] text-label2">一次面談をTimeTreeに登録</p>
                <p className="mt-1 truncate text-[17px] font-semibold">{ttTitle(a as never)}</p>
              </div>
              <label className="row flex min-h-[48px] items-center gap-3 px-4">
                <span className="text-[15px]">日時</span>
                <input
                  type="datetime-local"
                  step={600}
                  value={at}
                  onChange={(e) => e.target.value && setAt(e.target.value)}
                  className="ml-auto min-h-[32px] rounded-lg bg-fill/[0.12] px-2 py-1 text-[15px] text-label outline-none"
                />
              </label>
              <div className="row flex min-h-[44px] items-center px-4 text-[15px]">
                <span>長さ</span>
                <span className="ml-auto text-label2">10分 · グレー</span>
              </div>
              {err && <p className="px-4 pb-1 pt-2 text-[13px] text-ios-red">{err}</p>}
              <div className="p-3">
                <button onClick={save} disabled={busy || ok} aria-busy={busy || ok} className="btn-primary w-full py-3 text-[17px] disabled:opacity-60">
                  <Busy busy={busy} done={ok}>
                    登録
                  </Busy>
                </button>
              </div>
            </div>
            <button
              onClick={() => setOpen(false)}
              disabled={busy}
              className="glass press w-full rounded-2.5xl py-3.5 text-[17px] font-semibold text-accent"
            >
              キャンセル
            </button>
          </div>
        </div>
      )}
    </>
  );
}
