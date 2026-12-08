"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { AgeGender, PageHeader } from "@/components/ui";
import { ImeInput } from "@/components/ImeInput";
import { supabase, toIsoDateTime, type Applicant } from "@/lib/supabase";

const COLS =
  "id,name_kanji,name_kana,age,gender,phone,apply_date,source,location,second_interview_at,interview_done,meet_type,ob_person,ob_result,close_person,close_result,pass_contact,pass_first,visited,hired,pass_notified,active";
const DONE = ["実施", "未実施", "リスケ", "辞退", "実施前辞退"];
const MEET = ["対面", "zoom"];
const OB_RES = ["クローズ", "アンクロ", "未決", "継続"];
const CLOSE_RES = ["クローズ", "アンクロ"];
const PASS = ["〇", "✕"];
const ME = "ob-me"; // 自分の名前（担当で絞り込み）
const WINDOW_DAYS = 14; // 二次がこれより前の人は出さない（対応中・対応予定だけ）

type Row = { a: Applicant; t: number };

const resColor = (v?: string | null) =>
  v === "クローズ" ? "bg-ios-green text-white" : v === "アンクロ" ? "bg-ios-red text-white" : v ? "bg-fill/[0.2] text-label" : "";

function when(t: number) {
  const d = new Date(t);
  const w = "日月火水木金土"[d.getDay()];
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  return `${d.getMonth() + 1}/${d.getDate()}(${w}) ${hm}`;
}

export default function ObPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [me, setMe] = useState("");
  const [mine, setMine] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const [view, setView] = useState<"cal" | "list">("cal");
  const [day, setDay] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  });

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("applicants")
      .select(COLS)
      .eq("active", true)
      .not("second_interview_at", "is", null)
      .neq("second_interview_at", "")
      .or("pass_contact.is.null,pass_contact.neq.〇")
      .limit(500);
    if (error) return setErr(error.message);
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    from.setDate(from.getDate() - WINDOW_DAYS);
    setRows(
      ((data ?? []) as unknown as Applicant[])
        // 合格連絡済み・昔の取り込みデータ（時刻も応募日もない）は除く
        .filter((a) => !a.pass_notified && (/\d:\d/.test(a.second_interview_at ?? "") || a.apply_date))
        .map((a) => ({ a, t: new Date(toIsoDateTime(a.second_interview_at)).getTime() }))
        .filter((r) => r.t && r.t >= from.getTime())
        .sort((x, y) => x.t - y.t)
    );
    setErr(null);
  }, []);

  useEffect(() => {
    load();
    try {
      setMe(localStorage.getItem(ME) ?? "");
      setMine(!!localStorage.getItem(ME + "-on"));
    } catch {}
  }, [load]);

  const people = useMemo(() => {
    const s = new Set<string>();
    for (const r of rows ?? []) for (const n of [r.a.ob_person, r.a.close_person]) if (n?.trim()) s.add(n.trim());
    return [...s];
  }, [rows]);

  const shown = (rows ?? []).filter((r) => !mine || !me || r.a.ob_person === me || r.a.close_person === me);
  const today0 = new Date();
  today0.setHours(0, 0, 0, 0);
  const t0 = today0.getTime();
  const groups: [string, Row[]][] = [
    ["今日", shown.filter((r) => r.t >= t0 && r.t < t0 + 86400000)],
    ["これから", shown.filter((r) => r.t >= t0 + 86400000)],
    ["結果待ち", shown.filter((r) => r.t < t0)],
  ];
  const editRow = rows?.find((r) => r.a.id === edit) ?? null;

  return (
    <div className="space-y-5">
      <PageHeader title="OB" />

      {/* 担当で絞り込み */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => {
            const v = !mine;
            setMine(v);
            try {
              if (v) localStorage.setItem(ME + "-on", "1");
              else localStorage.removeItem(ME + "-on");
            } catch {}
          }}
          className={`press rounded-full px-3 py-1.5 text-[13px] font-medium ${mine && me ? "bg-label text-bg" : "bg-fill/[0.12] text-label"}`}
        >
          自分の担当だけ
        </button>
        <ImeInput
          value={me}
          onValue={(v) => {
            setMe(v);
            try {
              localStorage.setItem(ME, v);
            } catch {}
          }}
          list="ob-people"
          placeholder="自分の名前"
          className="w-28 rounded-full bg-fill/[0.12] px-3 py-1.5 text-[13px] outline-none placeholder:text-label3"
        />
      </div>
      <datalist id="ob-people">
        {people.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>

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
              {title} {list.length}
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
                <span className={`text-[11px] ${i === 0 ? "text-ios-red" : i === 6 ? "text-accent" : "text-label2"}`}>{"日月火水木金土"[i]}</span>
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-[16px] font-semibold ${
                    sel ? (isToday ? "bg-ios-red text-white" : "bg-label text-bg") : isToday ? "text-ios-red" : ""
                  }`}
                >
                  {new Date(t).getDate()}
                </span>
                <span className="flex h-1.5 gap-0.5">
                  {Array.from({ length: Math.min(n, 3) }).map((_, k) => (
                    <span key={k} className="h-1.5 w-1.5 rounded-full bg-accent" />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        {day !== today && (
          <button onClick={() => setDay(today)} className="mt-1 w-full text-center text-[13px] font-medium text-ios-red">
            今日へ
          </button>
        )}
      </div>

      {/* 1日のタイムライン */}
      <div className="card relative overflow-hidden" style={{ height: (H1 - H0) * PX + 12 }}>
        {Array.from({ length: H1 - H0 }, (_, i) => (
          <div key={i} className="absolute inset-x-0 flex items-start" style={{ top: i * PX + 6 }}>
            <span className="w-11 shrink-0 -translate-y-1/2 pr-1 text-right text-[11px] text-label3">{H0 + i}:00</span>
            <span className="h-px flex-1 bg-[rgb(var(--sep)/0.2)]" />
          </div>
        ))}
        {day === today && nowTop > 0 && nowTop < (H1 - H0) * PX && (
          <div className="absolute inset-x-0 z-10 flex items-center" style={{ top: nowTop + 6 }}>
            <span className="ml-9 h-2 w-2 -translate-y-px rounded-full bg-ios-red" />
            <span className="h-[1.5px] flex-1 bg-ios-red" />
          </div>
        )}
        {placed.map(({ r, col, cols }) => {
          const t = new Date(r.t);
          const top = Math.max(0, ((t.getHours() - H0) * 60 + t.getMinutes()) * (PX / 60));
          const a = r.a;
          const res = a.close_result || a.ob_result;
          const tone =
            res === "クローズ" ? "border-ios-green bg-ios-green/15" : res === "アンクロ" ? "border-ios-red bg-ios-red/12" : r.t < Date.now() ? "border-label3 bg-fill/[0.14]" : "border-accent bg-accent/12";
          return (
            <button
              key={a.id}
              onClick={() => onEdit(a.id)}
              className={`absolute overflow-hidden rounded-md border-l-[3px] px-1.5 py-1 text-left ${tone}`}
              style={{ top: top + 7, height: PX - 3, left: `calc(2.9rem + (100% - 3.2rem) * ${col / cols})`, width: `calc((100% - 3.2rem) / ${cols} - 3px)` }}
            >
              <span className="block truncate text-[13px] font-semibold leading-tight">
                {a.name_kanji || a.name_kana}
                <AgeGender age={a.age} gender={a.gender} />
              </span>
              <span className="block truncate text-[11px] leading-tight text-label2">
                {`${t.getHours()}:${String(t.getMinutes()).padStart(2, "0")}`}
                {a.meet_type && ` ${a.meet_type}`}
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

function ObRow({ r, onEdit }: { r: Row; onEdit: () => void }) {
  const { a } = r;
  const chip = (label: string, who?: string | null, res?: string | null) =>
    who || res ? (
      <span className="inline-flex items-center gap-1">
        <span className="text-label2">
          {label} {who || "未定"}
        </span>
        {res && <span className={`rounded px-1 text-[10px] font-bold ${resColor(res)}`}>{res}</span>}
      </span>
    ) : null;
  return (
    <li className="row flex items-center gap-3 py-2.5 pl-4 pr-3">
      <Link href={`/applicants/${a.id}`} className="min-w-0 flex-1">
        <span className="block text-[12px] font-semibold text-accent">
          {when(r.t)}
          {a.meet_type && <span className="ml-1.5 font-normal text-label2">{a.meet_type}</span>}
          {a.interview_done && a.interview_done !== "実施" && <span className="ml-1.5 text-ios-orange">{a.interview_done}</span>}
        </span>
        <span className="block truncate text-[16px] font-medium">
          {a.name_kanji || a.name_kana}
          <AgeGender age={a.age} gender={a.gender} />
        </span>
        <span className="flex flex-wrap gap-x-3 text-[12px]">
          {chip("OB", a.ob_person, a.ob_result)}
          {chip("クロ", a.close_person, a.close_result)}
          {a.pass_contact && <span className="text-ios-red">合格連絡 {a.pass_contact}</span>}
        </span>
      </Link>
      <button onClick={onEdit} className="press shrink-0 rounded-full bg-fill/[0.12] px-3 py-2 text-[13px] font-semibold text-accent">
        入力
      </button>
    </li>
  );
}

type Form = Pick<Applicant, "interview_done" | "meet_type" | "ob_person" | "ob_result" | "close_person" | "close_result" | "pass_contact">;

function ObSheet({ r, people, onClose, onSaved }: { r: Row; people: string[]; onClose: () => void; onSaved: () => void }) {
  const { a } = r;
  const [f, setF] = useState<Form>({
    interview_done: a.interview_done,
    meet_type: a.meet_type,
    ob_person: a.ob_person,
    ob_result: a.ob_result,
    close_person: a.close_person,
    close_result: a.close_result,
    pass_contact: a.pass_contact,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof Form, v: string | null) => setF((o) => ({ ...o, [k]: v }));

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      // 合格連絡〇＝採用。採用管理へ移ってOBタブからは消える
      const passed = f.pass_contact === "〇";
      const patch: Partial<Applicant> = {
        ...f,
        ...(passed ? { pass_first: true, visited: true, hired: true, pass_notified: true, stage: "合格連絡" } : {}),
      };
      const { error } = await supabase.from("applicants").update(patch).eq("id", a.id);
      if (error) throw new Error(error.message);
      // 合格者スプシにも書く（行がなければ追加）
      const res = await fetch("/api/sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ob",
          data: {
            ...f,
            name_kanji: a.name_kanji,
            name_kana: a.name_kana,
            gender: a.gender,
            age: a.age,
            source: a.source,
            location: a.location,
            apply_date: a.apply_date,
          },
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (j.error) throw new Error(`アプリには保存しました。スプシ失敗: ${j.error}`);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  const seg = (k: keyof Form, opts: string[]) => (
    <div className="flex flex-wrap gap-1.5">
      {opts.map((o) => (
        <button
          key={o}
          onClick={() => set(k, f[k] === o ? null : o)}
          className={`press rounded-full px-3 py-1.5 text-[13px] font-semibold ${f[k] === o ? (o === "クローズ" || o === "アンクロ" ? resColor(o) : "bg-accent text-white") : "bg-fill/[0.1] text-label"}`}
        >
          {o}
        </button>
      ))}
    </div>
  );
  const who = (k: "ob_person" | "close_person") => (
    <ImeInput
      value={f[k] ?? ""}
      onValue={(v) => set(k, v || null)}
      list="ob-people-sheet"
      placeholder="担当者名"
      className="w-full rounded-lg bg-fill/[0.1] px-2.5 py-2 text-[15px] outline-none placeholder:text-label3"
    />
  );
  const lab = (t: string) => <p className="mb-1 text-[12px] font-semibold text-label2">{t}</p>;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <button aria-label="閉じる" onClick={onClose} className="animate-fade-in absolute inset-0 bg-black/30" />
      <div className="glass animate-sheet-up relative max-h-[88vh] w-full max-w-md space-y-3 overflow-y-auto rounded-2.5xl p-4">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[17px] font-semibold">
            {a.name_kanji || a.name_kana}
            <AgeGender age={a.age} gender={a.gender} />
          </p>
          <button onClick={onClose} className="text-[15px] text-accent">
            閉じる
          </button>
        </div>
        <p className="-mt-2 text-[12px] text-label2">二次 {when(r.t)}</p>
        <datalist id="ob-people-sheet">
          {people.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>

        <div>
          {lab("実施/未実施")}
          {seg("interview_done", DONE)}
        </div>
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
          {seg("close_result", CLOSE_RES)}
        </div>
        <div>
          {lab("合格連絡（〇で採用・採用管理へ）")}
          {seg("pass_contact", PASS)}
        </div>

        {err && <p className="text-[13px] text-ios-red">{err}</p>}
        <button onClick={save} disabled={busy} className="btn-primary w-full py-3">
          {busy ? "保存中…" : "保存"}
        </button>
      </div>
    </div>
  );
}
