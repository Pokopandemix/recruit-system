"use client";
// 入社後の人員：役職・業務委託契約・案件。オーナーになったら、その人の組織ごとアプリから外す（独立）
import { useState } from "react";
import { supabase, type Applicant } from "@/lib/supabase";
import { namesOf, normName } from "@/lib/staff";
import { useStaff } from "@/lib/use-me";
import KickflowSheet, { type KfKind, type PosChange } from "@/components/KickflowSheet";

export const POSITIONS = ["ビギナー", "リーダー", "マネージャー", "オーナー"] as const;
export const PROJECTS = ["すまえる", "ASP", "CRTM大阪"] as const;

// その人の下にいる人（OB者＝ダイレクトリーダーをたどる）
async function orgOf(a: Applicant, list: ReturnType<typeof useStaff>[0]): Promise<Applicant[]> {
  const { data } = await supabase.from("applicants").select("*").eq("hired", true).eq("active", true).eq("started", true).limit(5000);
  const all = (data ?? []) as Applicant[];
  const out = new Map<string, Applicant>();
  let heads = namesOf(list, a.name_kanji);
  while (heads.length) {
    const next: string[] = [];
    for (const x of all)
      if (x.id !== a.id && !out.has(x.id) && heads.includes(normName(x.ob_person))) {
        out.set(x.id, x);
        next.push(...namesOf(list, x.name_kanji));
      }
    heads = next;
  }
  return [...out.values()];
}

export default function StaffCard({ a, patch, onError }: { a: Applicant; patch: (p: Partial<Applicant>, msg: string) => Promise<void>; onError: (m: string) => void }) {
  const [list] = useStaff();
  const [owner, setOwner] = useState<Applicant[] | null>(null);
  const [kf, setKf] = useState<KfKind | null>(null);
  const [pos, setPos] = useState<PosChange | undefined>();
  const pill = (on: boolean) => `press rounded-full px-3 py-1.5 text-[14px] font-semibold ${on ? "bg-accent text-white" : "bg-fill/[0.12] text-label"}`;

  const choose = async (p: string) => {
    if (p !== "オーナー") {
      const from = a.position ?? "ビギナー";
      if (from === p) return;
      await patch({ position: p }, `役職を${p}にしました`);
      // kickflowのポジション変更申請の内容を出す
      setPos({ from, to: p, day: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10) });
      setKf("ポジション変更");
      return;
    }
    setOwner(await orgOf(a, list));
  };
  const independ = async () => {
    const ids = [a.id, ...(owner ?? []).map((x) => x.id)];
    setOwner(null);
    const { error } = await supabase.from("applicants").update({ active: false, end_type: "脱落", dropout_reason: "独立" }).in("id", ids.slice(1));
    if (error) return onError(error.message);
    await patch({ position: "オーナー", active: false, end_type: "脱落", dropout_reason: "独立" }, `オーナー（独立）にしました。組織${ids.length}名をアプリから外しました`);
  };

  return (
    <div className="glass space-y-3 rounded-2.5xl p-4">
      <p className="text-[13px] font-semibold text-label2">役職</p>
      <div className="flex flex-wrap gap-2">
        {POSITIONS.map((p) => (
          <button key={p} onClick={() => choose(p)} className={pill((a.position ?? "ビギナー") === p)}>
            {p}
          </button>
        ))}
      </div>
      <p className="text-[13px] font-semibold text-label2">案件</p>
      <div className="flex flex-wrap gap-2">
        {PROJECTS.map((p) => (
          <button key={p} onClick={() => patch({ assignment: a.assignment === p ? null : p }, a.assignment === p ? "案件を外しました" : `案件を${p}にしました`)} className={pill(a.assignment === p)}>
            {p}
          </button>
        ))}
      </div>
      <button onClick={() => patch({ contract_signed: !a.contract_signed }, a.contract_signed ? "契約を未締結に戻しました" : "業務委託契約を締結済にしました")} className={`${pill(!!a.contract_signed)} w-full`}>
        業務委託契約：{a.contract_signed ? "締結済 ✓" : "未締結"}
      </button>

      <p className="text-[13px] font-semibold text-label2">kickflow申請（内容をコピー）</p>
      <div className="flex flex-wrap gap-2">
        {(["入社", "退社"] as const).map((k) => (
          <button key={k} onClick={() => setKf(k)} className="press rounded-full bg-accent/10 px-3 py-1.5 text-[14px] font-semibold text-accent">
            {k}
          </button>
        ))}
      </div>
      {kf && <KickflowSheet a={a} kind={kf} pos={pos} onClose={() => setKf(null)} />}

      {owner && (
        <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <button aria-label="閉じる" onClick={() => setOwner(null)} className="absolute inset-0 bg-black/30" />
          <div className="glass relative max-h-[80vh] w-full max-w-md space-y-3 overflow-y-auto rounded-2.5xl p-4">
            <p className="text-[17px] font-semibold">オーナー（独立）にしますか？</p>
            <p className="text-[14px] text-label2">
              {a.name_kanji}さんと、組織の{owner.length}名をアプリから外します（稼働中から消えます。データは残ります）
            </p>
            {owner.length > 0 && <p className="text-[14px]">{owner.map((x) => x.name_kanji).join("、")}</p>}
            <button onClick={independ} className="btn w-full bg-ios-red py-2.5 text-white">
              独立にする（{owner.length + 1}名）
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
