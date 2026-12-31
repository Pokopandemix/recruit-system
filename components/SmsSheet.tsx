"use client";

import { ImeTextarea } from "@/components/ImeInput";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { smsLink, smsText, smsText2, passFirstText, passFirstText2, displayName } from "@/lib/messages";
import type { EntryData } from "@/lib/supabase";

type P = EntryData & { pass_first?: boolean };

// SMSボタン：押すと文面が出て、コピー or メッセージアプリで開ける
export default function SmsButton({ p, className = "" }: { p: P; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className={`btn bg-ios-green/15 px-2.5 py-0.5 text-[13px] text-green-700 dark:text-green-300 ${className}`}
      >
        SMS
      </button>
      {open &&
        createPortal(
          <SmsSheet
            p={p}
            onClose={() => setOpen(false)}
            tabs={p.pass_first ? undefined : [{ label: "初回", text: smsText(p) }, { label: "2回目", text: smsText2(p) }]}
          />,
          document.body
        )}
    </>
  );
}

// 保留の人へ「一次通過」のSMS（次の土日のTimeTreeの空き枠を候補に入れる）
export function PassSmsButton({ p, className = "" }: { p: P; className?: string }) {
  const [choose, setChoose] = useState(false);
  const [sheet, setSheet] = useState<{ text: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // 1通目：次の土日のTimeTreeの空き枠を読んでから開く
  async function first() {
    setChoose(false);
    setBusy(true);
    try {
      const r = await fetch(`/api/timetree/free?loc=${encodeURIComponent(p.location === "大阪" ? "大阪" : "東京")}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setNote(`空き枠を読めませんでした（${j.error ?? r.status}）。日時を手で入れてください`);
      else setNote(j.slots.length ? "" : "次の土日に空き枠がありません。日時を手で入れてください");
      setSheet({ text: passFirstText(p, r.ok ? j.slots : []), title: "一次通過・1通目（日程の候補）" });
    } finally {
      setBusy(false);
    }
  }
  // 2通目：TimeTreeは読まない
  function second() {
    setChoose(false);
    setNote("");
    setSheet({ text: passFirstText2(p), title: "一次通過・2通目（日時確定）" });
  }
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setChoose(true);
        }}
        className={`btn bg-ios-purple/15 px-2.5 py-0.5 text-[13px] text-purple-700 dark:text-purple-300 ${className}`}
      >
        {busy ? "空き枠を確認中…" : "通過SMS"}
      </button>
      {choose &&
        createPortal(
          <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
            <button aria-label="閉じる" onClick={() => setChoose(false)} className="animate-fade-in absolute inset-0 bg-black/30" />
            <div className="glass animate-sheet-up relative w-full max-w-md space-y-2 rounded-2.5xl p-4">
              <p className="text-[15px] font-semibold">通過SMS · {displayName(p)}</p>
              <button onClick={first} className="btn-tinted w-full py-3">1通目（日程の候補を送る）</button>
              <button onClick={second} className="btn-tinted w-full py-3">2通目（日時が決まったら）</button>
              <button onClick={() => setChoose(false)} className="w-full py-2 text-[15px] text-accent">閉じる</button>
            </div>
          </div>,
          document.body
        )}
      {sheet &&
        createPortal(<SmsSheet p={p} initial={sheet.text} title={sheet.title} warn={note} onClose={() => setSheet(null)} />, document.body)}
    </>
  );
}

function SmsSheet({ p, onClose, initial, title, warn, tabs }: { p: P; onClose: () => void; initial?: string; title?: string; warn?: string; tabs?: { label: string; text: string }[] }) {
  const [text, setText] = useState(() => initial ?? smsText(p));
  const [tab, setTab] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setText(initial ?? smsText(p));
    setTab(0);
  }, [p, initial]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const t = document.createElement("textarea");
      t.value = text;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
      <button aria-label="閉じる" onClick={onClose} className="animate-fade-in absolute inset-0 bg-black/30" />
      <div className="glass animate-sheet-up relative w-full max-w-md space-y-3 rounded-2.5xl p-4">
        <div className="flex items-center justify-between">
          <p className="text-[15px] font-semibold">
            SMS · {displayName(p)}
            <span className="ml-1.5 text-[12px] font-normal text-label2">{title ?? (p.pass_first ? "最終面接のご案内" : tabs ? (tab === 0 ? "初回連絡" : "初回連絡・2回目") : "初回連絡")}</span>
          </p>
          <button onClick={onClose} className="text-[15px] text-accent">
            閉じる
          </button>
        </div>
        {tabs && (
          <div className="grid grid-cols-2 rounded-xl bg-fill/[0.12] p-0.5 text-[13px] font-semibold">
            {tabs.map((t, i) => (
              <button
                key={t.label}
                onClick={() => {
                  setTab(i);
                  setText(t.text);
                }}
                className={`rounded-lg py-1.5 ${tab === i ? "bg-surface shadow-sm" : "text-label2"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
        <ImeTextarea
          value={text}
          onValue={setText}
          rows={12}
          className="w-full resize-none rounded-xl bg-surface/70 p-3 text-[14px] leading-relaxed outline-none"
        />
        <div className="grid grid-cols-2 gap-2">
          <button onClick={copy} className="btn-tinted py-2.5">
            {copied ? "コピーしました" : "コピー"}
          </button>
          <a href={smsLink(p.phone, text)} className="btn-primary py-2.5">
            メッセージを開く
          </a>
        </div>
        {/〇/.test(text) && (
          <p className="text-center text-[12px] text-ios-orange">「〇」の部分が空です（応募媒体・職種・日時など）。文面を直すか、項目を入力してください</p>
        )}
        {warn && <p className="text-center text-[12px] text-ios-orange">{warn}</p>}
        {!p.phone && <p className="text-center text-[12px] text-ios-orange">電話番号が未入力です</p>}
      </div>
    </div>
  );
}
