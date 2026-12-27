"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { AgeGender, Busy, Co, PageHeader, useDone } from "@/components/ui";
import { ImeInput } from "@/components/ImeInput";
import { supabase, fromIsoDateTime, secondAt, toIsoDate, resultPatch, type Applicant } from "@/lib/supabase";
import StaffPick from "@/components/StaffPick";
import { useMe } from "@/lib/use-me";
import { canEdit } from "@/lib/staff";
import { obRemindText, passThanksText, smsLink } from "@/lib/messages";

const COLS =
  "id,name_kanji,name_kana,age,gender,phone,apply_date,source,location,second_interview_at,interview_done,meet_type,ob_remind_at,ob_reply,ob_visit,company,ob_person,ob_result,close_person,close_result,pass_contact,pass_first,visited,hired,pass_notified,orientation_done,ceo_done,started,stage,end_type,dropout_reason,active";
const MEET = ["対面", "zoom"];
const OB_RES = ["○", "△", "×"]; // ○すごく興味 △特になし ×落としたい・興味なし
const CLOSE_RES: [string, string][] = [["クローズ", "採用"], ["アンクロ", "不採用"]];
const REPLY = ["返信あり", "返信なし"];
const VISIT = ["来社", "来社なし", "辞退", "リスケ"];
// 来社の状況 → スプシの「実施/未実施」
const DONE_OF: Record<string, string> = { 来社: "実施", 来社なし: "未実施", 辞退: "辞退", リスケ: "リスケ" };
const PASS = ["〇", "✕"];

type Row = { a: Applicant; t: number; ext?: boolean; area?: string; title?: string }; // ext: アプリに見つからないTimeTreeの予定
type Ev = { uuid: string; title: string; start: number; area?: string; applicant_id: string | null };

const GOOD = ["クローズ", "○", "来社", "返信あり"];
const BAD = ["アンクロ", "×", "来社なし", "辞退"];
const resColor = (v?: string | null) =>
  !v ? "" : GOOD.includes(v) ? "bg-ios-green text-white" : BAD.includes(v) ? "bg-ios-red text-white" : "bg-ios-orange text-white";
// TimeTreeと同じ色：東京＝黄色・大阪＝紫
const AREA_COLOR: Record<string, string> = { 東京: "#e6a700", 大阪: "#8e44ec" };
const areaOf = (r: Row) => r.area || r.a.location || "";
const closeLabel = (v?: string | null) => (v === "クローズ" ? "採用" : v === "アンクロ" ? "不採用" : v);

function when(t: number) {
  const d = new Date(t);
  const w = "日月火水木金土"[d.getDay()];
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  return `${d.getMonth() + 1}/${d.getDate()}(${w}) ${hm}`;
}

export default function ObPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const [view, setView] = useState<"cal" | "list">("cal");
  const [day, setDay] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  });

  // 二次面接の予定はTimeTreeから（アプリの人とつないで）
  // 前回の結果を端末に保存しておき、開いた瞬間に表示 → 裏で最新に更新
  const [events, setEvents] = useState<Ev[] | null>(null);
  useEffect(() => {
    try {
      const c = JSON.parse(localStorage.getItem("ob-events") ?? "null");
      if (c) setEvents((cur) => cur ?? c);
    } catch {}
  }, []);
  const loadTT = useCallback(async (fresh = false) => {
    try {
      const res = await fetch(fresh ? `/api/timetree/ob?fresh=${Date.now()}` : "/api/timetree/ob");
      const j = await res.json();
      if (j.error) throw new Error(j.error);
      setEvents(j.events);
      try {
        localStorage.setItem("ob-events", JSON.stringify(j.events));
      } catch {}
    } catch (e) {
      setErr(`TimeTreeを読めませんでした: ${(e as Error).message}`);
    }
  }, []);

  const load = useCallback(async () => {
    if (!events) return;
    const ids = [...new Set(events.map((e) => e.applicant_id).filter(Boolean))] as string[];
    const map = new Map<string, Applicant>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await supabase.from("applicants").select(COLS).in("id", ids.slice(i, i + 100));
      if (error) return setErr(error.message);
      for (const a of (data ?? []) as unknown as Applicant[]) map.set(a.id, a);
    }
    const out: Row[] = [];
    for (const e of events) {
      const a = e.applicant_id ? map.get(e.applicant_id) : undefined;
      if (a && (a.pass_notified || a.pass_contact === "〇")) continue; // 合格連絡済みは採用管理へ
      out.push(a ? { a, t: e.start, area: e.area, title: e.title } : { a: { id: `tt-${e.uuid}`, name_kanji: e.title } as Applicant, t: e.start, ext: true, area: e.area, title: e.title });
    }
    setRows(out.sort((x, y) => x.t - y.t));
    setErr(null);
  }, [events]);

  useEffect(() => {
    loadTT();
    const t = setInterval(() => loadTT(), 5 * 60000); // TimeTreeは5分ごと
    return () => clearInterval(t);
  }, [loadTT]);

  // リアルタイム：誰かが更新したらすぐ反映（念のため30秒ごと・画面に戻ったときも）
  useEffect(() => {
    load();
    const ch = supabase
      .channel("ob")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "applicants" }, () => load())
      .subscribe();
    const t = setInterval(load, 30000);
    const vis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", vis);
    return () => {
      supabase.removeChannel(ch);
      clearInterval(t);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [load]);

  const people = useMemo(() => {
    const s = new Set<string>();
    for (const r of rows ?? []) for (const n of [r.a.ob_person, r.a.close_person]) if (n?.trim()) s.add(n.trim());
    return [...s];
  }, [rows]);

  const shown = rows ?? [];
  const today0 = new Date();
  today0.setHours(0, 0, 0, 0);
  const t0 = today0.getTime();
  const groups: [string, Row[]][] = [
    ["本日", shown.filter((r) => r.t >= t0 && r.t < t0 + 86400000)],
    ["明日以降", shown.filter((r) => r.t >= t0 + 86400000)],
    ["結果待ち", shown.filter((r) => r.t < t0)],
  ];
  const editRow = rows?.find((r) => r.a.id === edit && !r.ext) ?? null;

  // TimeTreeにだけある人をアプリに追加（件名からカナ・年齢・会社を読む）
  useEffect(() => {
    const r = rows?.find((x) => x.a.id === edit && x.ext);
    if (!r) return;
    setEdit(null);
    const title = r.a.name_kanji ?? "";
    const kana = title.normalize("NFKC").replace(/\s+/g, "").match(/[ァ-ヶー]{3,}/g)?.sort((x, y) => y.length - x.length)[0];
    if (!kana) return alert("件名から名前（カタカナ）を読めませんでした");
    const age = title.normalize("NFKC").match(/\((\d{2})\)/)?.[1] ?? null;
    void (async () => {
    const d = new Date(r.t);
    const p2 = (n: number) => String(n).padStart(2, "0");
    const at = fromIsoDateTime(`${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`);
    // すでにアプリにいれば開く。消えた人は応募管理スプシから戻す
    const res = await fetch("/api/restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kana, age, area: r.area, second_interview_at: at }) })
      .then((x) => x.json())
      .catch((e) => ({ error: (e as Error).message }));
    if (res.id) {
      if (!res.existed) await loadTT(true);
      if (confirm(res.existed ? "この人はアプリにいます。開きますか？" : `「${res.name || kana}」を応募管理からアプリに戻しました。開きますか？`)) location.href = `/applicants/${res.id}`;
      return;
    }
    if (res.error) return alert(res.error);
    if (!confirm(`応募管理にも見つかりません。「${kana}」をアプリに追加しますか？`)) return;
    supabase
      .from("applicants")
      .insert({
        name_kanji: kana,
        name_kana: kana,
        age,
        company: /universe/i.test(title) ? "universe" : "Antrace",
        location: r.area || null,
        second_interview_at: at,
        pass_first: true,
        stage: "一次通過",
        active: true,
        sources: "TimeTree",
      })
      .then(({ error }) => (error ? alert(error.message) : loadTT(true)));
    })();
  }, [edit, rows, loadTT]);

  return (
    <div className="space-y-5">
      <PageHeader title="直近の面接スケジュール" />


      {err && <p className="rounded-2xl bg-ios-red/10 px-4 py-2.5 text-[14px] text-ios-red">{err}</p>}
      {!rows && !err && <p className="py-6 text-center text-label3">読み込み中…</p>}

      {/* カレンダー / リスト */}
      <div className="grid grid-cols-2 rounded-xl bg-fill/[0.12] p-0.5 text-[13px] font-semibold">
        {(["cal", "list"] as const).map((v) => (
          <button key={v} onClick={() => setView(v)} className={`rounded-[10px] py-1.5 ${view === v ? "bg-surface shadow-sm" : "text-label2"}`}>
            {v === "cal" ? "カレンダー" : "リスト"}
          </button>
        ))}
      </div>

      {view === "cal" && rows && <Calendar rows={shown} day={day} setDay={setDay} onEdit={setEdit} />}

      {view === "list" && groups.map(([title, list]) =>
        list.length ? (
          <section key={title}>
            <h2 className="mb-1.5 px-1 text-[13px] font-semibold text-label2">
              {title}
            </h2>
            <ul className="card">
              {list.map((r) => (
                <ObRow key={r.a.id} r={r} onEdit={() => setEdit(r.a.id)} />
              ))}
            </ul>
          </section>
        ) : null
      )}
      {view === "list" && rows && !shown.length && <p className="py-6 text-center text-[15px] text-label3">対応中・対応予定の二次面接はありません</p>}

      {editRow &&
        createPortal(
          <ObSheet
            r={editRow}
            people={people}
            onClose={() => setEdit(null)}
            onSaved={() => {
              setEdit(null);
              load();
            }}
            onMoved={(t) => {
              // リスケ後：新しい日に移動して、予定もすぐ新しい日時に置き直す（裏でTimeTreeも読み直す）
              const d = new Date(t);
              d.setHours(0, 0, 0, 0);
              setDay(d.getTime());
              setEvents((ev) => ev?.map((e) => (e.applicant_id === editRow.a.id ? { ...e, start: t } : e)) ?? ev);
              loadTT(true);
            }}
          />,
          document.body
        )}
    </div>
  );
}

// ===== カレンダー（週の帯＋1日のタイムライン） =====
const DAY = 86400000;
const H0 = 8; // 表示する最初の時
const H1 = 23;
const PX = 46; // 1時間の高さ

function Calendar({ rows, day, setDay, onEdit }: { rows: Row[]; day: number; setDay: (d: number) => void; onEdit: (id: string) => void }) {
  const d = new Date(day);
  const weekStart = day - d.getDay() * DAY;
  const days = Array.from({ length: 7 }, (_, i) => weekStart + i * DAY);
  const today = new Date().setHours(0, 0, 0, 0);
  const count = (t: number) => rows.filter((r) => r.t >= t && r.t < t + DAY).length;
  const list = rows.filter((r) => r.t >= day && r.t < day + DAY).sort((x, y) => x.t - y.t);

  // 時間が重なる予定は横に並べる
  const placed: { r: Row; col: number; cols: number }[] = [];
  let group: { r: Row; col: number }[] = [];
  let groupEnd = 0;
  const flush = () => {
    const n = Math.max(1, ...group.map((g) => g.col + 1));
    group.forEach((g) => placed.push({ ...g, cols: n }));
    group = [];
  };
  for (const r of list) {
    if (r.t >= groupEnd) flush();
    const used = group.filter((g) => g.r.t + 3600000 > r.t).map((g) => g.col);
    let col = 0;
    while (used.includes(col)) col++;
    group.push({ r, col });
    groupEnd = Math.max(groupEnd, r.t + 3600000);
  }
  flush();

  const now = new Date();
  const nowTop = ((now.getHours() - H0) * 60 + now.getMinutes()) * (PX / 60);

  return (
    <div className="space-y-3">
      {/* 週の帯 */}
      <div className="card p-2">
        <div className="mb-1 flex items-center justify-between px-1">
          <button onClick={() => setDay(day - 7 * DAY)} className="px-2 text-[20px] text-accent" aria-label="前の週">
            ‹
          </button>
          <span className="text-[14px] font-semibold">
            {d.getFullYear()}年{d.getMonth() + 1}月
          </span>
          <button onClick={() => setDay(day + 7 * DAY)} className="px-2 text-[20px] text-accent" aria-label="次の週">
            ›
          </button>
        </div>
        <div className="grid grid-cols-7 text-center">
          {days.map((t, i) => {
            const n = count(t);
            const sel = t === day;
            const isToday = t === today;
            return (
              <button key={t} onClick={() => setDay(t)} className="flex flex-col items-center gap-0.5 py-1">
                {/* 今日は曜日の代わりに「今日」、日付は青の丸（選択中は塗りつぶし）。赤は祝日と紛らわしいので使わない */}
                <span className={`text-[11px] ${isToday ? "font-bold text-accent" : i === 0 ? "text-ios-red" : i === 6 ? "text-accent" : "text-label2"}`}>
                  {isToday ? "今日" : "日月火水木金土"[i]}
                </span>
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-[16px] font-semibold ${
                    sel ? (isToday ? "bg-accent text-white" : "bg-label text-bg") : isToday ? "text-accent ring-2 ring-inset ring-accent" : ""
                  }`}
                >
                  {new Date(t).getDate()}
                </span>
                <span className="flex h-1.5 gap-0.5">
                  {rows
                    .filter((r) => r.t >= t && r.t < t + DAY)
                    .slice(0, 4)
                    .map((r, k) => (
                      <span key={k} className="h-1.5 w-1.5 rounded-full" style={{ background: AREA_COLOR[areaOf(r)] ?? "#8e8e93" }} />
                    ))}
                </span>
              </button>
            );
          })}
        </div>
        {day !== today && (
          <button onClick={() => setDay(today)} className="mt-1 w-full text-center text-[13px] font-medium text-accent">
            今日へ
          </button>
        )}
      </div>

      {/* 1日のタイムライン */}
      <div className="card relative overflow-hidden" style={{ height: (H1 - H0) * PX + 28 }}>
        {Array.from({ length: H1 - H0 }, (_, i) => (
          <div key={i} className="absolute inset-x-0 flex items-start" style={{ top: i * PX + 16 }}>
            <span className="w-11 shrink-0 -translate-y-1/2 pr-1 text-right text-[11px] text-label3">{H0 + i}:00</span>
            <span className="h-px flex-1 bg-[rgb(var(--sep)/0.2)]" />
          </div>
        ))}
        {day === today && nowTop > 0 && nowTop < (H1 - H0) * PX && (
          <div className="absolute inset-x-0 z-10 flex items-center" style={{ top: nowTop + 16 }}>
            <span className="ml-9 h-2 w-2 -translate-y-px rounded-full bg-ios-red" />
            <span className="h-[1.5px] flex-1 bg-ios-red" />
          </div>
        )}
        {placed.map(({ r, col, cols }) => {
          const t = new Date(r.t);
          const top = Math.max(0, ((t.getHours() - H0) * 60 + t.getMinutes()) * (PX / 60));
          const a = r.a;
          const res = closeLabel(a.close_result) || a.ob_result;
          const v = a.ob_visit;
          const c = AREA_COLOR[areaOf(r)] ?? "#8e8e93";
          const faded = r.ext || v === "辞退" || v === "来社なし";
          return (
            <button
              key={a.id}
              onClick={() => onEdit(a.id)}
              className={`absolute overflow-hidden rounded-md border-l-[3px] px-1.5 py-1 text-left ${r.ext ? "border-dashed" : ""} ${faded ? "opacity-50" : ""}`}
              style={{ borderLeftColor: c, background: `${c}22`, top: top + 17, height: PX - 3, left: `calc(2.9rem + (100% - 3.2rem) * ${col / cols})`, width: `calc((100% - 3.2rem) / ${cols} - 3px)` }}
            >
              <span className="flex items-center gap-1 truncate text-[13px] font-semibold leading-tight">
                <span className="shrink-0 rounded px-1 text-[10px] font-bold text-white" style={{ background: c }}>
                  {areaOf(r) || "?"}
                </span>
                <span className="truncate">
                  {a.name_kanji || a.name_kana}
                  <AgeGender age={a.age} gender={a.gender} />
                  {!r.ext && <Co a={a} title={r.title} />}
                </span>
                {badge(v)}
              </span>
              <span className="block truncate text-[11px] leading-tight text-label2">
                {`${t.getHours()}:${String(t.getMinutes()).padStart(2, "0")}`}
                {a.ob_remind_at ? " リマインド済" : ""}
                {a.ob_reply ? ` ${a.ob_reply}` : ""}
                {a.ob_person && ` OB:${a.ob_person}`}
                {a.close_person && ` クロ:${a.close_person}`}
                {res && ` ${res}`}
              </span>
            </button>
          );
        })}
        {!list.length && <p className="absolute inset-x-0 top-1/3 text-center text-[14px] text-label3">この日の二次面接はありません</p>}
      </div>
    </div>
  );
}

// 「リマインド済・返信あり・来社」のように今の状況を短く
function statusText(a: Applicant): string {
  return [a.ob_visit, a.ob_reply, a.ob_remind_at && !a.ob_reply && !a.ob_visit ? "リマインド済" : null].filter(Boolean).join("・") || (a.meet_type ?? "");
}
const badge = (v: string | null | undefined, label = v) =>
  v ? <span className={`rounded px-1.5 py-px text-[10px] font-bold ${resColor(v)}`}>{label}</span> : null;

function ObRow({ r, onEdit }: { r: Row; onEdit: () => void }) {
  const { a } = r;
  if (r.ext)
    return (
      <li className="row px-4 py-2.5">
        <span className="block text-[12px] font-semibold text-label2">{when(r.t)}</span>
        <span className="block truncate text-[15px] text-label2">{a.name_kanji}</span>
        <span className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-ios-orange">アプリに見つかりません</span>
          <button onClick={onEdit} className="press rounded-full bg-fill/[0.12] px-3 py-1.5 text-[13px] font-semibold text-accent">
            アプリに追加
          </button>
        </span>
      </li>
    );
  return (
    <li className="row flex items-center gap-3 py-2.5 pl-4 pr-3">
      <Link href={`/applicants/${a.id}`} className="min-w-0 flex-1">
        <span className="block text-[12px] font-semibold text-accent">
          {when(r.t)}
          {a.meet_type && <span className="ml-1.5 font-normal text-label2">{a.meet_type}</span>}
        </span>
        <span className="flex items-center gap-1.5 truncate text-[16px] font-medium">
          <span className="shrink-0 rounded px-1 text-[11px] font-bold text-white" style={{ background: AREA_COLOR[areaOf(r)] ?? "#8e8e93" }}>
            {areaOf(r) || "?"}
          </span>
          {a.name_kanji || a.name_kana}
          <AgeGender age={a.age} gender={a.gender} />
          <Co a={a} title={r.title} />
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[12px] text-label2">
          {a.ob_remind_at ? badge("リマインド済", "リマインド済") : <span className="text-ios-orange">未リマインド</span>}
          {badge(a.ob_reply)}
          {badge(a.ob_visit)}
          {a.ob_person && <span>OB {a.ob_person}</span>}
          {badge(a.ob_result)}
          {a.close_person && <span>クロ {a.close_person}</span>}
          {badge(a.close_result, closeLabel(a.close_result))}
        </span>
      </Link>
      <button onClick={onEdit} className="press shrink-0 rounded-full bg-fill/[0.12] px-3 py-2 text-[13px] font-semibold text-accent">
        入力
      </button>
    </li>
  );
}

type Form = Pick<Applicant, "meet_type" | "ob_person" | "ob_result" | "close_person" | "close_result" | "pass_contact">;

// スプシ（合格者）にも書く。行がなければ追加
async function toSheet(a: Applicant, data: Record<string, string | null>) {
  const res = await fetch("/api/sheet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "ob",
      data: {
        ob_day: toIsoDate(secondAt(a)).replace(/-/g, "/") || undefined, // 合格表の二次面接日
        ...data,
        name_kanji: a.name_kanji,
        name_kana: a.name_kana,
        gender: a.gender,
        age: a.age,
        source: a.source,
        location: a.location,
        apply_date: a.apply_date,
        job: a.job_title || a.desired_job,
      },
    }),
  });
  const j = await res.json().catch(() => ({}));
  if (j.error) throw new Error(`アプリには保存しました。スプシ失敗: ${j.error}`);
}

function ObSheet({ r, people, onClose, onSaved, onMoved }: { r: Row; people: string[]; onClose: () => void; onSaved: () => void; onMoved: (t: number) => void }) {
  // 押した状況はすぐ画面に出す（みんなの画面へはリアルタイム更新で反映）
  const [mine, setMine] = useState<Partial<Applicant>>({});
  const a = { ...r.a, ...mine } as Applicant;
  const me = useMe();
  const editable = canEdit(me, r.a); // リーダーはOB者が自分の人だけ
  const [f, setF] = useState<Form>({
    meet_type: a.meet_type,
    ob_person: a.ob_person,
    ob_result: a.ob_result,
    close_person: a.close_person,
    close_result: a.close_result,
    pass_contact: a.pass_contact,
  });
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, flash] = useDone();
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof Form, v: string | null) => setF((o) => ({ ...o, [k]: v }));

  async function run(fn: () => Promise<unknown>, close = false) {
    setBusy(true);
    setSaving(close);
    setErr(null);
    try {
      await fn();
      if (close) {
        setBusy(false);
        setSaving(false);
        await flash(); // ✓を見せてから閉じる
        return onSaved();
      }
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
    setSaving(false);
  }
  const upd = async (p: Partial<Applicant>) => {
    const full = resultPatch(a, p); // 採用/不採用・ステータスも合わせて保存（他のタブも同じになる）
    const { error } = await supabase.from("applicants").update(full).eq("id", a.id);
    if (error) throw new Error(error.message);
    setMine((m) => ({ ...m, ...full }));
  };

  // 当日の状況：押したらすぐ保存（みんなの画面にすぐ反映）
  const status = (k: "ob_reply" | "ob_visit", v: string) =>
    run(async () => {
      const next = a[k] === v ? null : v;
      await upd({ [k]: next, ...(k === "ob_visit" && next === "来社" ? { visited: true } : {}) });
      if (k === "ob_visit") await toSheet(a, { interview_done: next ? DONE_OF[next] : "" });
    });
  const remind = () => upd({ ob_remind_at: new Date().toISOString() }).catch(() => {});
  // リスケ：二次の日時を変えてTimeTreeの予定も動かす
  const [at, setAt] = useState(() => {
    const d = new Date(r.t - new Date(r.t).getTimezoneOffset() * 60000); // 端末の時刻のまま
    return d.toISOString().slice(0, 16);
  });
  const move = () =>
    run(async () => {
      const res = await fetch("/api/timetree/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: a.id, kind: "second", at }),
      }).catch(() => null);
      const j = await res?.json().catch(() => ({}));
      if (!res?.ok || !j?.ok) throw new Error(`リスケ：${j?.error ?? "失敗しました"}`);
      if (/見つかりません/.test(j.message ?? "")) throw new Error(j.message);
      // 日時を変えたら「リスケ」の印は外す（スプシの実施/未実施も空に戻す）
      await upd({ ob_visit: null });
      await toSheet(a, { interview_done: "", ob_day: at.slice(0, 10).replace(/-/g, "/") }).catch(() => {});
      onMoved(new Date(`${at}:00+09:00`).getTime());
    }, true);

  const save = () =>
    run(async () => {
      // 合格連絡〇＝採用。採用管理へ移ってOBタブからは消える
      const passed = f.pass_contact === "〇";
      await upd({ ...f, ...(passed ? { pass_first: true, visited: true, hired: true, pass_notified: true } : {}) });
      await toSheet(a, f);
    }, true);

  const pill = (on: boolean, v: string) =>
    `press rounded-full px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50 ${on ? resColor(v) || "bg-accent text-white" : "bg-fill/[0.1] text-label"}`;
  const seg = (k: keyof Form, opts: string[]) => (
    <div className="flex flex-wrap gap-1.5">
      {opts.map((o) => (
        <button key={o} onClick={() => set(k, f[k] === o ? null : o)} className={pill(f[k] === o, k === "meet_type" ? "" : o)}>
          {o}
        </button>
      ))}
    </div>
  );
  const who = (k: "ob_person" | "close_person") => <StaffPick value={f[k]} onChange={(v) => set(k, v)} />;
  const lab = (t: string) => <p className="mb-1 text-[12px] font-semibold text-label2">{t}</p>;
  // 番号提示SMSの番号：合格連絡する人が毎回違うので空から入力。使った番号は候補に出す（端末ごと）
  const [tel, setTel] = useState("");
  const [tels] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("ob-tels") ?? "[]");
    } catch {
      return [];
    }
  });
  const rememberTel = () => {
    const v = tel.trim();
    if (!v) return;
    try {
      localStorage.setItem("ob-tels", JSON.stringify([v, ...tels.filter((x) => x !== v)].slice(0, 8)));
    } catch {}
  };
  const passed = f.close_result === "クローズ";
  const sms = passed ? passThanksText(a as unknown as Parameters<typeof passThanksText>[0], tel) : obRemindText({ ...(a as unknown as Record<string, string>), ob_person: f.ob_person ?? undefined, meet_type: f.meet_type ?? undefined });

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <button aria-label="閉じる" onClick={onClose} className="animate-fade-in absolute inset-0 bg-black/30" />
      <div className="glass animate-sheet-up relative max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-2.5xl p-4">
        <div className="flex items-center gap-2">
          <Link href={`/applicants/${a.id}`} className="min-w-0 flex-1 truncate text-[17px] font-semibold">
            {a.name_kanji || a.name_kana}
            <AgeGender age={a.age} gender={a.gender} />
            <Co a={a} title={r.title} />
          </Link>
          <button onClick={onClose} className="text-[15px] text-accent">
            閉じる
          </button>
        </div>
        <p className="-mt-2 text-[12px] text-label2">二次 {when(r.t)}</p>
        {!editable && (
          <p className="rounded-xl bg-ios-orange/10 px-3 py-2 text-[13px] text-ios-orange">
            閲覧のみ：OB者が{me?.staff ?? "自分"}の人だけ編集できます{a.ob_person ? `（この人のOB者：${a.ob_person}）` : "（OB者がまだ決まっていない人は管理者が編集します）"}
          </p>
        )}
        <fieldset disabled={!editable} className="min-w-0 space-y-3">

        {/* 当日の状況（押すとすぐ保存） */}
        <div className="space-y-2 rounded-2xl bg-fill/[0.06] p-3">
          {passed && (
            <input
              type="tel"
              inputMode="tel"
              value={tel}
              onChange={(e) => setTel(e.target.value)}
              list="ob-tels"
              placeholder="提示する電話番号（合格連絡する人の番号）"
              className="w-full rounded-lg bg-fill/[0.1] px-2.5 py-2 text-[15px] outline-none placeholder:text-label3"
            />
          )}
          <datalist id="ob-tels">
            {tels.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <div className="flex gap-2">
            <a
              href={smsLink(a.phone, sms)}
              onClick={passed ? rememberTel : remind}
              className={`press flex flex-1 items-center justify-center rounded-xl py-2.5 text-[15px] font-semibold text-white ${a.phone && (!passed || tel.trim()) ? "bg-ios-green" : "pointer-events-none bg-label3"}`}
            >
              {passed ? "番号提示" : "SMS"}
            </a>
            <button
              onClick={() => upd({ ob_remind_at: a.ob_remind_at ? null : new Date().toISOString() }).catch(() => {})}
              className={`press flex flex-1 items-center justify-center rounded-xl py-2.5 text-[15px] font-semibold ${a.ob_remind_at ? "bg-accent text-white" : "bg-fill/[0.12] text-label"}`}
            >
              {a.ob_remind_at ? `✓ リマインド済 ${new Date(a.ob_remind_at).toLocaleTimeString("ja-JP", { hour: "numeric", minute: "2-digit" })}` : "リマインド済"}
            </button>
          </div>
          {lab("返信")}
          <div className="flex flex-wrap gap-1.5">
            {REPLY.map((o) => (
              <button key={o} disabled={busy} onClick={() => status("ob_reply", o)} className={pill(a.ob_reply === o, o)}>
                {o}
              </button>
            ))}
          </div>
          {lab("来社")}
          <div className="flex flex-wrap gap-1.5">
            {VISIT.map((o) => (
              <button key={o} disabled={busy} onClick={() => status("ob_visit", o)} className={pill(a.ob_visit === o, o)}>
                {o}
              </button>
            ))}
          </div>
          {a.ob_visit === "リスケ" && (
            <div className="space-y-1">
              <div className="flex gap-2">
                <input type="datetime-local" step={600} value={at} onChange={(e) => setAt(e.target.value)} className="min-w-0 flex-1 rounded-lg bg-fill/[0.1] px-2.5 py-2 text-[15px] outline-none" />
                <button onClick={move} disabled={busy || !at} className="press shrink-0 rounded-lg bg-ios-orange px-4 text-[15px] font-semibold text-white disabled:opacity-50">
                  変更
                </button>
              </div>
              <p className="text-[12px] text-ios-orange">新しい日時を入れて「変更」：アプリとTimeTreeの予定が動きます</p>
            </div>
          )}
        </div>

        {/* 担当と結果（保存で記録） */}
        <div>
          {lab("対面/zoom")}
          {seg("meet_type", MEET)}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            {lab("OB者")}
            {who("ob_person")}
          </div>
          <div>
            {lab("クロ面者")}
            {who("close_person")}
          </div>
        </div>
        <div>
          {lab("OB結果")}
          {seg("ob_result", OB_RES)}
        </div>
        <div>
          {lab("クロ面結果")}
          <div className="flex flex-wrap gap-1.5">
            {CLOSE_RES.map(([v, label]) => (
              <button key={v} onClick={() => set("close_result", f.close_result === v ? null : v)} className={pill(f.close_result === v, v)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div>
          {lab("合格連絡（〇で採用管理へ）")}
          {seg("pass_contact", PASS)}
        </div>

        {err && <p className="text-[13px] text-ios-red">{err}</p>}
        <button onClick={save} disabled={busy || done} aria-busy={saving || done} className="btn-primary w-full py-3">
          <Busy busy={saving} done={done}>
            保存
          </Busy>
        </button>
        </fieldset>
      </div>
    </div>
  );
}
