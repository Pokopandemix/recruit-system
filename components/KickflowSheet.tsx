"use client";
// kickflow「01.ガイズ情報連携申請」に入れる内容を、項目ごとにコピーできるように出す（APIが使えないので貼り付けで申請）
import { useState } from "react";
import { toIsoDate, type Applicant } from "@/lib/supabase";

const KF_URL = "https://venturesupport.kickflow.com/dashboard/mytickets";

function splitName(n: string): [string, string] {
  const s = n.normalize("NFKC").trim().split(/\s+/);
  return s.length >= 2 ? [s[0], s.slice(1).join("")] : [s[0] ?? "", ""];
}

export function entryRows(a: Applicant): [string, string][] {
  const [sei, mei] = splitName(a.name_kanji ?? "");
  return [
    ["申請チーム", "株式会社Antrace"],
    ["種別", "ガイズの入社"],
    ["入社種別", "新しく入社"],
    ["ガイズ氏名（姓）漢字", sei],
    ["ガイズ氏名（名）漢字", mei],
    ["配属案件名", a.assignment ?? ""],
    ["入社日", toIsoDate(a.start_date ?? a.start) || ""],
    ["業務委託契約書の締結済チェック", a.contract_signed ? "締結済" : "未締結"],
  ];
}

export function leaveRows(a: Applicant): [string, string][] {
  return [
    ["申請チーム", "株式会社Antrace"],
    ["種別", "ガイズの退社"],
    ["退社種別", "退社"],
    ["対象のガイズ（ガイズマスタで名前検索）", (a.name_kanji ?? "").normalize("NFKC").replace(/\s+/g, "")],
    ["退職日", toIsoDate(a.resign) || ""],
  ];
}

export type PosChange = { from: string; to: string; day: string };
export function posRows(a: Applicant, c: PosChange): [string, string][] {
  return [
    ["申請チーム", "株式会社Antrace"],
    ["種別", "ポジション変更"],
    ["対象のガイズ（ガイズマスタで名前検索）", (a.name_kanji ?? "").normalize("NFKC").replace(/\s+/g, "")],
    ["昇格/降格日", c.day],
    ["（変更前）ポジション", c.from],
    ["（変更後）ポジション", c.to],
  ];
}

export type KfKind = "入社" | "退社" | "ポジション変更";

export default function KickflowSheet({ a, kind, pos, onClose }: { a: Applicant; kind: KfKind; pos?: PosChange; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const rows = kind === "入社" ? entryRows(a) : kind === "退社" ? leaveRows(a) : posRows(a, pos ?? { from: "", to: a.position ?? "", day: "" });
  const copy = (k: string, v: string) => navigator.clipboard.writeText(v).then(() => setCopied(k));
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <button aria-label="閉じる" onClick={onClose} className="absolute inset-0 bg-black/30" />
      <div className="glass relative max-h-[85vh] w-full max-w-md space-y-2 overflow-y-auto rounded-2.5xl p-4">
        <p className="text-[17px] font-semibold">kickflow {kind}申請</p>
        <p className="text-[13px] text-label2">01.ガイズ情報連携申請。項目を押すとコピーします</p>
        {rows.map(([k, v]) => (
          <button key={k} onClick={() => copy(k, v)} className="press flex w-full items-center justify-between gap-3 rounded-xl bg-fill/[0.12] px-3 py-2 text-left">
            <span className="text-[13px] text-label2">{k}</span>
            <span className={`text-[15px] font-semibold ${v ? "" : "text-ios-red"}`}>{v || "未入力"}{copied === k ? " ✓" : ""}</span>
          </button>
        ))}
        <a href={KF_URL} target="_blank" rel="noreferrer" className="btn-primary block w-full py-2.5 text-center">
          kickflowを開く
        </a>
      </div>
    </div>
  );
}
