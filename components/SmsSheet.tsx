"use client";

import { ImeTextarea } from "@/components/ImeInput";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { smsLink, smsText, displayName } from "@/lib/messages";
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
      {open && createPortal(<SmsSheet p={p} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function SmsSheet({ p, onClose }: { p: P; onClose: () => void }) {
  const [text, setText] = useState(() => smsText(p));
  const [copied, setCopied] = useState(false);
  useEffect(() => setText(smsText(p)), [p]);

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
            <span className="ml-1.5 text-[12px] font-normal text-label2">{p.pass_first ? "最終面接のご案内" : "初回連絡"}</span>
          </p>
          <button onClick={onClose} className="text-[15px] text-accent">
            閉じる
          </button>
        </div>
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
        {!p.phone && <p className="text-center text-[12px] text-ios-orange">電話番号が未入力です</p>}
      </div>
    </div>
  );
}
