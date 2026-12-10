"use client";

import { useState } from "react";
import { toIsoDateTime, type Applicant } from "@/lib/supabase";

// リスケ：一次・二次の日時を変えて、TimeTreeの予定も同じ日時にずらす
export default function Reschedule({ a, onDone, onMsg }: { a: Applicant; onDone: (patch: Partial<Applicant>, found: boolean) => void; onMsg: (m: string) => void }) {
  const [kind, setKind] = useState<"first" | "second" | null>(null);
  const [at, setAt] = useState("");
  const [busy, setBusy] = useState(false);

  const open = (k: "first" | "second") => {
    setKind(k);
    setAt(toIsoDateTime(k === "first" ? a.first_at : a.second_interview_at) || "");
  };
  async function save() {
    if (!kind || !at) return;
    setBusy(true);
    const r = await fetch("/api/timetree/move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: a.id, kind, at }),
    }).catch(() => null);
    const j = await r?.json().catch(() => ({}));
    setBusy(false);
    if (!r?.ok || !j?.ok) return onMsg(`リスケ：${j?.error ?? "失敗しました"}`);
    onDone(j.patch, !/見つかりません/.test(j.message));
    onMsg(j.message);
    setKind(null);
  }

  return (
    <div className="mt-3">
      <div className="grid grid-cols-2 gap-1.5">
        <button onClick={() => open("first")} className={`press rounded-xl py-2 text-[14px] font-semibold ${kind === "first" ? "bg-accent text-white" : "bg-fill/[0.12] text-label"}`}>
          一次をリスケ
        </button>
        <button
          onClick={() => open("second")}
          disabled={!a.pass_first}
          className={`press rounded-xl py-2 text-[14px] font-semibold disabled:opacity-40 ${kind === "second" ? "bg-accent text-white" : "bg-fill/[0.12] text-label"}`}
        >
          二次をリスケ
        </button>
      </div>
      {kind && (
        <div className="mt-2 flex gap-2">
          <input type="datetime-local" step={600} value={at} onChange={(e) => setAt(e.target.value)} className="field min-w-0 flex-1" />
          <button onClick={save} disabled={busy || !at} className="btn-primary shrink-0 px-4 disabled:opacity-50">
            {busy ? "変更中…" : "変更"}
          </button>
        </div>
      )}
      {kind && <p className="mt-1 text-[12px] text-label3">{kind === "first" ? "一次" : "二次"}の日時を変えて、TimeTreeの予定も同じ日時に動かします</p>}
    </div>
  );
}
