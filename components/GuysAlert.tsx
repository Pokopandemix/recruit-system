"use client";
// ガイズマスタ（VS入社済み）・ブラックリストに載っている人なら赤い警告を出す
import { useEffect, useState } from "react";
import type { GuysHit } from "@/lib/guys";

type P = { name_kanji?: string | null; name_kana?: string | null; phone?: string | null };

export function GuysAlert({ p, onHits }: { p: P; onHits?: (h: GuysHit[]) => void }) {
  const [hits, setHits] = useState<GuysHit[]>([]);
  const [err, setErr] = useState("");
  const key = [p.name_kanji, p.name_kana, p.phone].map((s) => (s ?? "").trim()).join("|");
  useEffect(() => {
    if (key === "||") {
      setHits([]);
      onHits?.([]);
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await fetch("/api/guys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
        const j = await r.json();
        if (!live) return;
        setHits(j.hits ?? []);
        onHits?.(j.hits ?? []);
        setErr(j.error ? `ガイズ／ブラックリストを確認できませんでした（${j.error}）` : "");
      } catch {
        if (live) setErr("ガイズ／ブラックリストを確認できませんでした");
      }
    }, 600);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!hits.length) return err ? <p className="px-4 text-[12px] text-label3">{err}</p> : null;
  return (
    <div className="animate-fade-up space-y-2 rounded-2xl bg-ios-red/10 p-3 ring-1 ring-ios-red/40">
      {hits.map((h, i) => (
        <div key={i}>
          <p className="text-[15px] font-bold text-ios-red">
            ⚠ {h.kind}：{h.name}
            <span className="ml-1.5 text-[12px] font-medium">（{h.matches.join("・")}一致）</span>
          </p>
          {h.info && <p className="text-[12px] text-label2">{h.info}</p>}
        </div>
      ))}
    </div>
  );
}
