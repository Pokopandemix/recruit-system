"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { fmt, type Call } from "@/lib/calls";

const COLOR: Record<string, string> = {
  留守: "text-ios-orange",
  時節: "text-accent",
  繋がった: "text-ios-green",
  SMS: "text-[#8e44ec]",
  対象外: "text-ios-red",
};

// コール履歴（対応中タブで記録したもの）
export default function CallHistory({ id }: { id: string }) {
  const [calls, setCalls] = useState<Call[]>([]);
  useEffect(() => {
    supabase
      .from("calls")
      .select("*")
      .eq("applicant_id", id)
      .order("at", { ascending: false })
      .then(({ data }) => setCalls((data ?? []) as Call[]));
  }, [id]);
  if (!calls.length) return null;
  return (
    <section>
      <h2 className="section-title">コール履歴</h2>
      <ul className="card">
        {calls.map((c) => (
          <li key={c.id} className="row flex gap-3 px-4 py-2 text-[14px]">
            <span className="shrink-0 tabular-nums text-label2">{fmt(c.at)}</span>
            <span className={`shrink-0 font-semibold ${COLOR[c.result] ?? ""}`}>{c.result}</span>
            {c.memo && <span className="min-w-0 text-label2">{c.memo}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
