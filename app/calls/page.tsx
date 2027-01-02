"use client";

import { useMe } from "@/lib/use-me";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AgeGender, Co, Icon, PageHeader, useUndo } from "@/components/ui";
import { garaSet } from "@/lib/gara";
import SwipeRow from "@/components/SwipeRow";
import { ImeInput } from "@/components/ImeInput";
import { supabase, toIsoDateTime, type Applicant } from "@/lib/supabase";
import { daysSinceApply, fmt, logCall, syncEntryToCalls, type Call } from "@/lib/calls";
import { enablePush, pushState } from "@/lib/push-client";

const COLS =
  "id,name_kanji,name_kana,age,gender,phone,apply_date,created_at,source,job_title,desired_job,location,company,email,address,residence,job,current_status,days_per_week,other_applications,start_available,memo,next_call_at,sms_talked,in_call,active,temp_manual,hold_since,first_at";
const PENDING = "call-pending"; // 発信ボタンを押した人（戻ってきたらその人の画面を開く）

type Row = { a: Applicant; calls: Call[]; rusu: number };

// 左の小さな札：保留（面談済み・結果待ち）／ 時節 ／ 留守N（どれでもなければ空き）
function StatusChip({ r, className = "" }: { r: Row; className?: string }) {
  const hold = !!r.a.hold_since;
  const t = hold ? "保留" : r.a.next_call_at ? "時節" : r.rusu > 0 ? `留守${r.rusu}` : "";
  return (
    <span
      className={`inline-block w-[2.4rem] rounded py-0.5 text-center text-[10px] font-bold leading-tight ${
        hold ? "bg-ios-purple text-white" : r.a.next_call_at ? "bg-accent text-white" : r.rusu > 0 ? "bg-ios-orange text-white" : ""
      } ${className}`}
    >
      {t || "\u00a0"}
    </span>
  );
}

// 電話番号を見やすく（090-1234-5678 / 03-1234-5678）
const telText = (s: string) => {
  const d = s.replace(/\D/g, "");
  if (/^0[789]0\d{8}$/.test(d)) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (/^0\d{9}$/.test(d)) return `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}`;
  return s;
};

export default function CallsPage() {
  const me = useMe(); // リーダーは見るだけ
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  const [push, setPush] = useState<string>("");

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("applicants")
      .select(COLS)
      .or("in_call.eq.true,first_at.not.is.null") // 一次面接がまだの人（コール中＋一次の日時が入った人）
      .eq("active", true)
      .is("archived_at", null) // 応募管理でアーカイブした人は出さない（連動）
      .or("pass_first.is.null,pass_first.eq.false") // 一次通過・辞退の人は出さない
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) return setErr(error.message);
    let list = (data ?? []) as unknown as Applicant[];
    // 応募から5日たった人は自動で外す（一次の日時が入った人・時節の予定がこれからある人は残す）。左スライドで外すのと同じ扱い
    const old = list.filter((a) => !a.first_at && daysSinceApply(a) >= 5 && !(a.next_call_at && new Date(a.next_call_at).getTime() > Date.now()));
    if (old.length) {
      const oldIds = old.map((a) => a.id);
      const { error: e2 } = await supabase.from("applicants").update({ in_call: false, next_call_at: null, archived_at: new Date().toISOString() }).in("id", oldIds);
      if (!e2) {
        await Promise.all(old.map((a) => logCall(a.id, "外す", "応募から5日たったので自動で外しました")));
        list = list.filter((a) => !oldIds.includes(a.id));
      }
    }
    const ids = list.map((a) => a.id);
    const calls: Call[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const { data: c } = await supabase.from("calls").select("*").in("applicant_id", ids.slice(i, i + 100)).order("at", { ascending: false });
      calls.push(...((c ?? []) as Call[]));
    }
    setRows(
      list.map((a) => {
        const cs = calls.filter((c) => c.applicant_id === a.id);
        return { a, calls: cs, rusu: cs.filter((c) => c.result === "留守").length };
      })
    );
    setErr(null);
  }, []);

  useEffect(() => {
    load();
    // 応募管理にいて対応中にいない人を入れる（入れた人がいたら読み直す）
    syncEntryToCalls().then((n) => {
      if (n) load();
    });
    setPush(pushState());
    // 電話から戻ってきたら結果を聞く
    const back = () => {
      if (document.visibilityState !== "visible") return;
      load();
      try {
        const p = JSON.parse(localStorage.getItem(PENDING) ?? "null") as { id: string; t: number } | null;
        if (p && Date.now() - p.t < 60 * 60000) {
          localStorage.removeItem(PENDING);
          router.push(`/calls/${p.id}`); // 電話から戻ったら、その人の画面で記録する
        }
      } catch {}
    };
    document.addEventListener("visibilitychange", back);
    back();
    return () => document.removeEventListener("visibilitychange", back);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  // 左スライドで対応中から外す（元に戻せる）
  const undo = useUndo();
  const archive = async (r: Row) => {
    const { a } = r;
    setRows((rs) => rs?.filter((x) => x.a.id !== a.id) ?? rs);
    // 応募管理からも消す（アーカイブと連動）
    const { error } = await supabase.from("applicants").update({ in_call: false, next_call_at: null, archived_at: new Date().toISOString() }).eq("id", a.id);
    if (error) {
      alert(error.message);
      return load();
    }
    await logCall(a.id, "外す");
    undo.show(`${a.name_kanji || a.name_kana || ""}を外しました`, async () => {
      await supabase.from("applicants").update({ in_call: true, next_call_at: a.next_call_at, archived_at: null }).eq("id", a.id);
      load();
    });
  };

  const { scheduled, toCall, firstWait } = useMemo(() => {
    const all = rows ?? [];
    const t = (v: string | null) => +new Date(toIsoDateTime(v) || 0);
    const shown = all.filter((r) => !r.a.first_at);
    return {
      firstWait: all.filter((r) => r.a.first_at).sort((x, y) => t(x.a.first_at) - t(y.a.first_at)),
      scheduled: shown.filter((r) => r.a.next_call_at).sort((x, y) => +new Date(x.a.next_call_at!) - +new Date(y.a.next_call_at!)),
      toCall: shown
        .filter((r) => !r.a.next_call_at)
        .sort((x, y) => x.rusu - y.rusu || +new Date(y.a.created_at) - +new Date(x.a.created_at)), // 留守が少ない順、同じなら新しい順
    };
  }, [rows]);

  // ガラ回し：最後の記録が留守の人（時節・一次の日時なし）を、その留守が古い順に
  const gara = useMemo(() => {
    const last = (r: Row) => r.calls.find((c) => c.result !== "メモ");
    return toCall
      .filter((r) => last(r)?.result === "留守")
      .sort((x, y) => +new Date(last(x)!.at) - +new Date(last(y)!.at));
  }, [toCall]);
  const startGara = () => {
    garaSet({ ids: gara.map((r) => r.a.id), names: Object.fromEntries(gara.map((r) => [r.a.id, r.a.name_kanji || r.a.name_kana || ""])) });
    router.push(`/calls/${gara[0].a.id}`);
  };

  return (
    <div className="space-y-5">
      {me?.leader && <p className="rounded-2xl bg-ios-orange/10 px-4 py-2.5 text-[14px] text-ios-orange">閲覧のみ：対応中（一次前）の人は管理者が操作します</p>}
      <fieldset disabled={!!me?.leader} className="min-w-0 space-y-5">
      <PageHeader
        title="対応中"
        right={
          push !== "on" && push !== "unsupported" ? (
            <button
              onClick={async () => setPush(await enablePush())}
              className="btn-glass px-3 py-1 text-[13px]"
            >
              {Icon.bell("h-4 w-4")}
              通知をオン
            </button>
          ) : null
        }
      />
      {push === "denied" && <p className="text-[13px] text-ios-red">通知が許可されていません。iPhoneの設定 → 通知 から許可してください</p>}
      {push === "unsupported" && (
        <p className="text-[13px] text-label2">通知を使うには、Safariの共有ボタン →「ホーム画面に追加」から開いてください</p>
      )}


      {err && <p className="rounded-2xl bg-ios-red/10 px-4 py-2.5 text-[14px] text-ios-red">{err}</p>}
      {!rows && !err && <p className="py-6 text-center text-label3">読み込み中…</p>}

      {undo.node}
      {gara.length > 0 && (
        <button onClick={startGara} className="btn-tinted w-full py-3 text-[15px] font-semibold">
          ガラ回し（留守の人 {gara.length}人・古い順）
        </button>
      )}
      {scheduled.length > 0 && <Section title="時節" rows={scheduled} onArchive={archive} />}
      {toCall.length > 0 && <Section title="時節なし" rows={toCall} onArchive={archive} />}
      {firstWait.length > 0 && <Section title="一次面接待ち" rows={firstWait} onArchive={archive} />}
      {rows && !scheduled.length && !toCall.length && !firstWait.length && <p className="py-6 text-center text-[15px] text-label3">対応中の人はいません</p>}

      </fieldset>
    </div>
  );
}

function Section({ title, rows, onArchive }: { title: string; rows: Row[]; onArchive: (r: Row) => void }) {
  return (
    <section>
      <h2 className="mb-1.5 px-1 text-[13px] font-semibold text-label2">{title}</h2>
      <ul className="card">
        {rows.map((r) => (
          <SwipeRow key={r.a.id} className="row" onAction={() => onArchive(r)} label="外す">
            <CallRow r={r} />
          </SwipeRow>
        ))}
      </ul>
    </section>
  );
}

function CallRow({ r }: { r: Row }) {
  const { a } = r;
  const at = a.next_call_at ? new Date(a.next_call_at).getTime() : 0;
  const late = at && at < Date.now();
  const soon = at && !late && at - Date.now() < 10 * 60000;
  const last = r.calls[0];
  return (
    <div className="flex items-center gap-2 py-2 pl-2 pr-2">
      {/* 押すとその人の画面（留守・時節・繋がった などの記録もそこで） */}
      <Link href={`/calls/${a.id}`} className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <StatusChip r={r} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[16px] font-medium leading-snug">
            {a.name_kanji || a.name_kana}
            <AgeGender age={a.age} gender={a.gender} />
            {a.phone && <span className="ml-2 text-[13px] font-normal tabular-nums text-label2">{telText(a.phone)}</span>}
          </span>
          <span className="mt-0.5 block break-words text-[12px] leading-snug text-label2">
            <Co a={a} className="mr-1" />
            {a.next_call_at ? (
              <span className={`font-semibold ${late ? "text-ios-red" : soon ? "text-ios-orange" : "text-accent"}`}>
                時節 {fmt(a.next_call_at)}
                {late ? "（過ぎています）" : ""}
              </span>
            ) : (
              `応募から${daysSinceApply(a)}日`
            )}
            {a.next_call_at && r.rusu > 0 && ` · 留守${r.rusu}`}
            {a.sms_talked && " · SMSあり"}
            {last && ` · 最終 ${fmt(last.at)}`}
          </span>
        </span>
      </Link>
      <a
        href={`tel:${(a.phone ?? "").replace(/[^\d+]/g, "")}`}
        onClick={() => {
          try {
            localStorage.setItem(PENDING, JSON.stringify({ id: a.id, t: Date.now() }));
          } catch {}
        }}
        aria-label="発信"
        className={`press flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${a.phone ? "bg-ios-green" : "pointer-events-none bg-label3"}`}
      >
        {Icon.phone("h-5 w-5")}
      </a>
    </div>
  );
}
