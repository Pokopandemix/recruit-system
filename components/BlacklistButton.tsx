"use client";
import { useEffect, useRef, useState } from "react";
import { logCall } from "@/lib/calls";

// ブラックリスト送信フォームへ自動入力して送る
const STATUS = ["求人クレームリスク", "求人バッティング", "その他"] as const;
type P = { id: string; name_kanji?: string | null; name_kana?: string | null; phone?: string | null; age?: string | number | null; source?: string | null };

const split = (s?: string | null) => {
  const p = (s ?? "").trim().split(/[\s　]+/).filter(Boolean);
  return p.length >= 2 ? [p[0], p.slice(1).join("")] : [p[0] ?? "", ""];
};

export function BlacklistButton({ a, onDone }: { a: P; onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [f, setF] = useState(() => {
    const [last, first] = split(a.name_kanji);
    const [lastKana, firstKana] = split(a.name_kana);
    return { last, first, lastKana, firstKana, status: "", other: "", detail: "" };
  });
  const touched = useRef(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    touched.current = true;
    setF((x) => ({ ...x, [k]: e.target.value }));
  };
  // 開いたら、苗字・名前が分かれていない名前を自動で分けて入れておく
  const [splitting, setSplitting] = useState(false);
  useEffect(() => {
    if (!open || (f.first && f.firstKana)) return;
    setSplitting(true);
    fetch("/api/split-name", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kanji: a.name_kanji ?? "", kana: a.name_kana ?? "" }) })
      .then((r) => r.json())
      .then((o) => {
        if (!o.error && !touched.current) setF((x) => ({ ...x, last: o.last || x.last, first: o.first || x.first, lastKana: o.lastKana || x.lastKana, firstKana: o.firstKana || x.firstKana }));
      })
      .catch(() => {})
      .finally(() => setSplitting(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const ready = f.last && f.first && f.lastKana && f.firstKana && f.status && (f.status !== "その他" || f.other.trim());

  async function send() {
    if (!ready || busy) return;
    if (!confirm(`${f.last} ${f.first} さんをブラックリストに送信します。\n本当にいいですか？`)) return;
    setBusy(true);
    setErr("");
    const r = await fetch("/api/blacklist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...f, phone: a.phone, age: a.age == null ? "" : String(a.age), source: a.source }),
    }).then((r) => r.json()).catch(() => ({ error: "通信できませんでした" }));
    setBusy(false);
    if (r.error) return setErr(r.error);
    void logCall(a.id, "メモ" as never, `ブラックリスト送信（${f.status}）`);
    setOpen(false);
    onDone("ブラックリストに送信しました");
  }

  return (
    <>
      <div className="card">
        <button onClick={() => setOpen(true)} className="flex w-full items-center justify-center gap-2 py-3 text-[17px] font-semibold text-ios-red hl">
          ブラックリスト
        </button>
      </div>
      {open && (
        <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <button aria-label="閉じる" onClick={() => !busy && setOpen(false)} className="animate-fade-in absolute inset-0 bg-black/30" />
          <div className="animate-sheet-up relative max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-2.5xl bg-surface p-4 shadow-xl">
            <p className="text-center text-[17px] font-semibold text-ios-red">ブラックリストに送信</p>
            {splitting && <p className="text-center text-[13px] text-label2">苗字と名前を分けています…</p>}
            <div className="grid grid-cols-2 gap-2">
              <input className="field" placeholder="苗字（漢字）" value={f.last} onChange={set("last")} />
              <input className="field" placeholder="名前（漢字）" value={f.first} onChange={set("first")} />
              <input className="field" placeholder="苗字（フリガナ）" value={f.lastKana} onChange={set("lastKana")} />
              <input className="field" placeholder="名前（フリガナ）" value={f.firstKana} onChange={set("firstKana")} />
            </div>
            <p className="text-[13px] text-label2">
              {[a.phone, a.age != null && a.age !== "" && `${a.age}歳`, a.source].filter(Boolean).join(" · ") || "電話・年齢・媒体なし"}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {STATUS.map((s) => (
                <button
                  key={s}
                  onClick={() => setF((x) => ({ ...x, status: s }))}
                  style={{ "--c": "var(--red)" } as React.CSSProperties}
                  className={`tile press py-2.5 text-[13px] ${f.status === s ? "" : "tile-off"}`}
                >
                  {s.replace("求人", "")}
                </button>
              ))}
            </div>
            {f.status === "その他" && <input className="field" placeholder="その他の理由（必須）" value={f.other} onChange={set("other")} />}
            <textarea className="field min-h-[80px]" placeholder="ブラック理由の詳細（手入力）" value={f.detail} onChange={set("detail")} />
            {err && <p className="text-[13px] text-ios-red">{err}</p>}
            <button
              disabled={!ready || busy}
              onClick={() => void send()}
              style={{ "--c": "var(--red)" } as React.CSSProperties}
              className="tile press w-full py-3 text-[17px] font-semibold"
            >
              {busy ? "送信中…" : "送信する"}
            </button>
            <button onClick={() => setOpen(false)} disabled={busy} className="w-full py-2 text-[15px] text-accent">
              キャンセル
            </button>
          </div>
        </div>
      )}
    </>
  );
}
