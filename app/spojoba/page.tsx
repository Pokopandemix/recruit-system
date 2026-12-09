"use client";

import { useEffect, useState } from "react";
import { supabase, toIsoDate } from "@/lib/supabase";
import { PageHeader } from "@/components/ui";

// スポジョバのステータス更新用：応募媒体がスポジョバの人を、スポジョバ側でつけるステータスごとに並べる
// （Claude in Chrome がこの画面を読んで、スポジョバの管理画面を更新する）
type A = {
  id: string;
  name_kanji: string | null;
  name_kana: string | null;
  phone: string | null;
  email: string | null;
  apply_date: string | null;
  active: boolean | null;
  pass_first: boolean | null;
  end_type: string | null;
  dropout_reason: string | null;
  ob_visit: string | null;
  close_result: string | null;
};
const GROUPS = ["最終面接", "辞退", "不採用"] as const;
type G = (typeof GROUPS)[number];

function target(a: A): G | null {
  if (a.close_result === "アンクロ" || a.end_type === "不採用") return "不採用";
  if (a.end_type === "脱落" || a.ob_visit === "辞退" || /辞退/.test(a.dropout_reason ?? "")) return "辞退";
  if (a.pass_first) return "最終面接";
  return null; // まだ選考中
}

export default function SpojobaPage() {
  const [rows, setRows] = useState<A[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      const all: A[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from("applicants")
          .select("id,name_kanji,name_kana,phone,email,apply_date,active,pass_first,end_type,dropout_reason,ob_visit,close_result")
          .ilike("source", "%スポジョバ%")
          .order("created_at", { ascending: false })
          .range(from, from + 999);
        if (error) return setErr(error.message);
        all.push(...((data ?? []) as A[]));
        if (!data || data.length < 1000) break;
      }
      setRows(all);
    })();
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader title="スポジョバ更新" back={{ href: "/entry", label: "戻る" }} />
      <p className="text-[13px] text-label2">応募媒体がスポジョバの人を、スポジョバでつけるステータスごとに並べています。選考中の人は出していません。</p>
      {err && <p className="text-[13px] text-ios-red">{err}</p>}
      {!rows && !err && <p className="py-6 text-center text-label3">読み込み中…</p>}
      {rows &&
        GROUPS.map((g) => {
          const list = rows.filter((a) => target(a) === g);
          return (
            <section key={g}>
              <h2 className="mb-1.5 px-1 text-[15px] font-bold">
                {g}（{list.length}人）
              </h2>
              <table className="card w-full text-left text-[13px]">
                <thead className="text-label2">
                  <tr>
                    <th className="px-3 py-2">名前</th>
                    <th className="px-3 py-2">ふりがな</th>
                    <th className="px-3 py-2">電話</th>
                    <th className="px-3 py-2">メール</th>
                    <th className="px-3 py-2">応募日</th>
                    <th className="px-3 py-2">スポジョバのステータス</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((a) => (
                    <tr key={a.id} className="border-t border-sep/20">
                      <td className="px-3 py-2">{a.name_kanji}</td>
                      <td className="px-3 py-2">{a.name_kana}</td>
                      <td className="px-3 py-2">{a.phone}</td>
                      <td className="px-3 py-2 break-all">{a.email}</td>
                      <td className="px-3 py-2">{toIsoDate(a.apply_date) || a.apply_date}</td>
                      <td className="px-3 py-2 font-semibold">{g}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          );
        })}
    </div>
  );
}
