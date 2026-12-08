"use client";

import { ImeInput } from "@/components/ImeInput";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import TimeTreeButton from "@/components/TimeTreeButton";
import FieldList from "@/components/FieldList";
import { AgeGender, Icon, PageHeader } from "@/components/ui";
import SmsButton from "@/components/SmsSheet";
import { slotStart, ttNote, ttTitle } from "@/lib/messages";
import {
  supabase,
  ENTRY_FIELDS,
  JOBS,
  fieldPatch,
  getField,
  prefOf,
  type TextKey,
  COMPANIES,
  ENTRY_AREAS,
  fitOption,
  normName,
  normKana,
  normPhone,
  searchFilter,
  type Applicant,
  type EntryData,
  endLabel,
  areaRow,
  areaDot,
} from "@/lib/supabase";

type Hit = {
  where: "アプリ" | "応募管理スプシ";
  id?: string;
  row?: number;
  name: string;
  phone?: string;
  info?: string;
  matches: string[];
  reds?: string[];
};

// 画像を長辺1568px（AI側の上限）のJPEGに縮小してbase64化（送信を軽く・速く）
async function toJpeg(file: File): Promise<{ media_type: "image/jpeg"; data: string; url: string }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/jpeg", 0.8);
  return { media_type: "image/jpeg", data: url.split(",")[1], url };
}

function today() {
  const d = new Date();
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

async function findInApp(f: EntryData): Promise<Hit[]> {
  const ors: string[] = [];
  const phone = normPhone(f.phone);
  if (phone) ors.push(`phone.eq.${phone}`);
  const n = normName(f.name_kanji);
  if (n) ors.push(`name_kanji.ilike.*${[...n].join("*")}*`);
  const k = normKana(f.name_kana);
  if (k) {
    ors.push(`name_kana.ilike.*${[...k].join("*")}*`);
    const hira = k.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
    ors.push(`name_kana.ilike.*${[...hira].join("*")}*`);
  }
  if (!ors.length) return [];
  const { data } = await supabase
    .from("applicants")
    .select("id,name_kanji,name_kana,phone,age,residence,stage,active,end_type,source,apply_date")
    .or(ors.join(","))
    .limit(30);
  return ((data ?? []) as Applicant[])
    .map((a) => {
      const m: string[] = [];
      if (phone && normPhone(a.phone) === phone) m.push("電話");
      if (n && normName(a.name_kanji) === n) m.push("名前");
      if (k && normKana(a.name_kana) === k) m.push("カナ");
      if (m.length && f.age && a.age === f.age) m.push("年齢");
      if (m.length && f.residence && a.residence && normName(a.residence) === normName(f.residence)) m.push("住まい");
      return {
        where: "アプリ" as const,
        id: a.id,
        name: a.name_kanji,
        phone: a.phone ?? "",
        info: [a.stage, a.active ? "" : endLabel(a), a.source].filter(Boolean).join(" / "),
        matches: m,
      };
    })
    .filter((h) => h.matches.length);
}

type Card = {
  key: number;
  f: EntryData;
  thumbs: string[];
  checking?: boolean;
  checked?: boolean;
  hits: Hit[];
  sheetErr?: string | null;
  saving?: boolean;
  done?: string; // 登録済みメッセージ
  tt?: string; // TimeTreeの結果
  ttFailed?: boolean;
  error?: string;
};

// TimeTreeに予定（10分単位で切り上げ・まとめて登録なら10分ずつずらす）
async function addToTimeTree(f: EntryData, slot: number): Promise<{ ok: boolean; text: string }> {
  try {
    const res = await fetch("/api/timetree/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ title: ttTitle(f), note: ttNote(f), start: slotStart(slot), minutes: 10 }] }),
    });
    const j = await res.json();
    const r = j.results?.[0];
    if (j.error) return { ok: false, text: `TimeTree失敗: ${j.error}` };
    if (!r?.ok) return { ok: false, text: r?.error ?? "TimeTree失敗" };
    const label = j.label ? `（ラベル: ${j.label}）` : `（グレーのラベルが見つからず: ${(j.labels ?? []).join(" / ")}）`;
    return { ok: true, text: `TimeTreeに登録しました${label}` };
  } catch {
    return { ok: false, text: "TimeTree失敗（接続できませんでした）" };
  }
}

let seq = 1;
const newCard = (f: EntryData = {}, thumbs: string[] = []): Card => ({
  key: seq++,
  f: { apply_date: today(), company: "Antrace", ...f },
  thumbs,
  hits: [],
});
const isBlank = (c: Card) => !c.done && Object.entries(c.f).every(([k, v]) => k === "apply_date" || k === "company" || !v);

export default function EntryPage() {
  const [cards, setCards] = useState<Card[]>([]); // 手入力はめったにないので最初は出さない
  const [reading, setReading] = useState(false);
  const [sec, setSec] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bulk, setBulk] = useState(false);
  const [reload, setReload] = useState(0);
  const [hint, setHint] = useState(""); // 読み取りへのひとこと指示（例：全部スポジョバ）

  const patch = (key: number, p: Partial<Card>) =>
    setCards((cs) => cs.map((c) => (c.key === key ? { ...c, ...p } : c)));

  useEffect(() => {
    if (!reading) return;
    setSec(0);
    const t = setInterval(() => setSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [reading]);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setReading(true);
    setMsg(null);
    const t0 = Date.now();
    try {
      const images = await Promise.all([...files].map(toJpeg));
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images: images.map(({ media_type, data }) => ({ media_type, data })), hint }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "読み取り失敗");
      const people = j.people as (Record<string, string> & { images: number[] })[];
      if (!people.length) throw new Error("人の情報が見つかりませんでした");
      const added = people.map(({ images: idx, ...d }) => {
        const f: EntryData = {};
        for (const [k, v] of Object.entries(d)) {
          if (!v) continue;
          const spec = ENTRY_FIELDS.find((x) => x.key === k);
          (f as Record<string, string>)[k] = spec?.options ? fitOption(v, spec.options) : v;
        }
        if (f.location && !ENTRY_AREAS.includes(f.location)) delete f.location; // 大阪・東京以外は空に
        f.company = fitOption(f.company, COMPANIES) || "Antrace";
        if (f.job_title) f.desired_job = fitOption(f.job_title, JOBS); // スプシ用の短い表記
        if (f.address) f.residence = prefOf(f.address) || f.address; // スプシ「住まい」用の都道府県
        return newCard(f, (idx ?? []).map((i) => images[i]?.url).filter(Boolean));
      });
      setCards((cs) => [...cs.filter((c) => !isBlank(c)), ...added]);
      setHint(""); // 指示は1回ごと
      setMsg({ ok: true, text: `${people.length}人分を読み取りました（${Math.round((Date.now() - t0) / 1000)}秒）` });
      for (const c of added) check(c);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setReading(false);
    }
  }

  async function check(card: Card): Promise<{ hits: Hit[]; sheetErr: string | null }> {
    patch(card.key, { checking: true, sheetErr: null });
    const app = await findInApp(card.f);
    let sheet: Hit[] = [];
    let sheetErr: string | null = null;
    try {
      const res = await fetch("/api/sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check", data: card.f }),
      });
      const j = await res.json();
      if (j.error) sheetErr = j.detail ? `${j.error} / ${j.detail}` : j.error;
      else sheet = (j.hits ?? []).map((h: Hit) => ({ ...h, where: "応募管理スプシ" }));
    } catch {
      sheetErr = "スプシに接続できませんでした";
    }
    const hits = [...sheet, ...app].sort((a, b) => b.matches.length - a.matches.length);
    patch(card.key, { checking: false, checked: true, hits, sheetErr });
    return { hits, sheetErr };
  }

  const sheetQueue = useRef<Promise<void>>(Promise.resolve());

  // 登録ボタン：重複チェック→アプリ・スプシのうち「まだ無い方」にだけ登録する
  async function register(card: Card, slot = 0) {
    const f = card.f;
    if (!f.name_kanji?.trim() && !f.name_kana?.trim()) {
      patch(card.key, { error: "名前（漢字かカナ）は必須です" });
      return;
    }
    patch(card.key, { saving: true, error: undefined });
    const { hits, sheetErr } = card.checked ? { hits: card.hits, sheetErr: card.sheetErr ?? null } : await check(card);
    // 同じ人とみなす：電話一致、または2項目以上一致（名前だけ一致は別人かもしれないので登録する）
    const same = (h: Hit) => h.matches.includes("電話") || h.matches.length >= 2;
    const inApp = hits.some((h) => h.where === "アプリ" && same(h));
    const inSheet = hits.some((h) => h.where === "応募管理スプシ" && same(h));
    const who = f.name_kanji || f.name_kana;
    if (inApp && inSheet) {
      patch(card.key, { saving: false, done: `${who} はアプリ・スプシとも登録済みです（登録しませんでした）` });
      return;
    }
    if (!inApp) {
      const payload = Object.fromEntries(
        Object.entries(f).map(([k, v]) => [k, k === "phone" ? normPhone(v) || null : k === "name_kana" ? normKana(v) || null : v?.trim() || null])
      );
      const { error } = await supabase
        .from("applicants")
        .insert({ ...payload, stage: "応募", active: true, sources: "応募管理アプリ" });
      if (error) {
        patch(card.key, { saving: false, error: error.message });
        return;
      }
      setReload((r) => r + 1);
    }
    const appNote = inApp ? "アプリは登録済み" : "アプリに登録しました";
    // TimeTreeは、アプリにもスプシにも無かった新しい人だけ
    const isNew = !inApp && !inSheet;
    if (isNew) addToTimeTree(f, slot).then((tt) => patch(card.key, { tt: tt.text, ttFailed: !tt.ok }));
    if (inSheet || sheetErr) {
      const sheetNote = inSheet ? "・スプシは登録済み" : `・スプシ未確認のため追記していません（${sheetErr}）`;
      patch(card.key, { saving: false, done: `${who}：${appNote}${sheetNote}`, tt: isNew ? "TimeTree登録中…" : undefined });
      return;
    }
    // スプシ・TimeTreeは裏で続ける（待たない）
    patch(card.key, { saving: false, done: `${who}：${appNote}（スプシ追記中…）`, tt: isNew ? "TimeTree登録中…" : undefined, ttFailed: false });
    sheetQueue.current = sheetQueue.current.then(async () => {
      let sheetNote = "";
      try {
        const res = await fetch("/api/sheet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // スプシのメモ欄には書かない（メモになる項目は送らない）
          body: JSON.stringify({
            action: "append",
            data: {
              ...f,
              phone: normPhone(f.phone),
              name_kana: normKana(f.name_kana),
              memo: "",
              days_per_week: "",
              job: "",
              other_applications: "",
              start_available: "",
              visit_at: "",
              impression: "",
            },
          }),
        });
        const j = await res.json();
        sheetNote = j.error ? `（スプシ追記失敗: ${j.error}）` : `・スプシ${j.row}行目に追記`;
      } catch {
        sheetNote = "（スプシ追記失敗）";
      }
      patch(card.key, { done: `${who}：${appNote}${sheetNote.replace(/^・?/, "・")}` });
    });
  }

  // まとめて登録（スプシの行がずれないよう1人ずつ順番に）
  async function registerAll() {
    setBulk(true);
    let i = 0;
    for (const c of cards.filter((c) => !c.done)) await register(c, i++);
    setBulk(false);
  }

  // このカードを別のカードにまとめる（空いている項目だけ埋める）
  function mergeInto(from: Card, toKey: number) {
    setCards((cs) =>
      cs
        .filter((c) => c.key !== from.key)
        .map((c) => {
          if (c.key !== toKey) return c;
          const f = { ...c.f };
          for (const [k, v] of Object.entries(from.f))
            if (v && !(f as Record<string, string>)[k]) (f as Record<string, string>)[k] = v;
          return { ...c, f, thumbs: [...c.thumbs, ...from.thumbs], checked: false, hits: [] };
        })
    );
  }

  const ready = cards.filter((c) => !c.done).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="応募管理"
        right={
          <>
            <TimeTreeButton onDone={() => setReload((r) => r + 1)} />
            <button onClick={() => setCards((cs) => [...cs, newCard()])} className="btn-glass h-7 w-7 p-0" aria-label="手入力で追加">
              {Icon.plus()}
            </button>
            <label className={`btn-primary cursor-pointer px-3 py-1 text-[13px] ${reading ? "opacity-60" : ""}`}>
              {Icon.camera()}
              {reading ? `読み取り中 ${sec}秒` : "読み取り"}
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                disabled={reading}
                onChange={(e) => {
                  onFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
          </>
        }
      />

      <label className="flex items-center gap-2 rounded-xl bg-fill/[0.12] px-3 py-2 text-label2">
        {Icon.camera()}
        <ImeInput
          value={hint}
          onValue={setHint}
          placeholder="読み取りへの指示（例：全部スポジョバ）"
          className="w-full bg-transparent text-[16px] text-label outline-none placeholder:text-label3"
        />
        {hint && (
          <button onClick={() => setHint("")} className="text-label3" aria-label="クリア">
            ✕
          </button>
        )}
      </label>

      {reading && (
        <div className="card animate-fade-up flex items-center gap-3 p-4 text-[15px] text-label2">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
          AIが読み取り中… {sec}秒
        </div>
      )}
      {msg && (
        <p
          className={`animate-fade-up rounded-2xl px-4 py-2.5 text-[14px] ${
            msg.ok ? "bg-ios-green/10 text-green-700 dark:text-green-300" : "bg-ios-red/10 text-ios-red"
          }`}
        >
          {msg.text}
        </p>
      )}

      {cards.map((c, i) => (
        <EntryCard
          key={c.key}
          c={c}
          no={i + 1}
          others={cards
            .filter((o) => o.key !== c.key && !o.done)
            .map((o) => ({ key: o.key, label: `${cards.indexOf(o) + 1}人目 ${o.f.name_kanji ?? ""}` }))}
          onChange={(k, v) => patch(c.key, { f: { ...c.f, ...fieldPatch(k as TextKey, v) } as EntryData, checked: false })}
          onCheck={() => check(c)}
          onRegister={() => register(c)}
          onMerge={(to) => mergeInto(c, to)}
          onRemove={() => setCards((cs) => cs.filter((o) => o.key !== c.key))}
          onRetryTT={async () => {
            patch(c.key, { tt: "TimeTreeに登録中…" });
            const tt = await addToTimeTree(c.f, 0);
            patch(c.key, { tt: tt.text, ttFailed: !tt.ok });
          }}
        />
      ))}

      {ready > 1 && (
        <div className="flex justify-end">
          <button onClick={registerAll} disabled={bulk} className="btn-primary">
            {bulk ? "登録中…" : `${ready}人をまとめて登録`}
          </button>
        </div>
      )}

      <RecentEntries reload={reload} />
    </div>
  );
}

function EntryCard({
  c,
  no,
  others,
  onChange,
  onCheck,
  onRegister,
  onMerge,
  onRemove,
  onRetryTT,
}: {
  c: Card;
  no: number;
  others: { key: number; label: string }[];
  onChange: (k: keyof EntryData, v: string) => void;
  onCheck: () => void;
  onRegister: () => void;
  onMerge: (to: number) => void;
  onRemove: () => void;
  onRetryTT: () => void;
}) {
  const dup = c.hits.length > 0;
  if (c.done)
    return (
      <div className="animate-fade-up flex items-center gap-2 rounded-2xl bg-ios-green/10 px-4 py-3 text-[15px] text-green-700 dark:text-green-300">
        {Icon.check("h-5 w-5 shrink-0")}
        <span className="flex-1">
          {c.done}
          {c.tt && <span className={`block text-[13px] ${c.ttFailed ? "text-ios-red" : "text-label2"}`}>{c.tt}</span>}
        </span>
        {c.ttFailed && (
          <button onClick={onRetryTT} className="btn-tinted px-2.5 py-0.5 text-[13px]">
            TimeTree再登録
          </button>
        )}
        <SmsButton p={c.f} />
      </div>
    );
  return (
    <section className="animate-fade-up space-y-2">
      <div className="flex flex-wrap items-center gap-2 px-4">
        <span className="text-[13px] font-medium uppercase text-label2">{no}人目</span>
        <span className="flex gap-1 rounded-full bg-fill/[0.12] p-0.5">
          {[...new Set([...COMPANIES, c.f.company || "Antrace"])].map((co) => (
            <button
              key={co}
              type="button"
              onClick={() => onChange("company", co)}
              className={`press rounded-full px-2.5 py-0.5 text-[12px] font-semibold transition-all duration-300 ${
                (c.f.company || "Antrace") === co ? "bg-surface text-label shadow-sm" : "text-label2"
              }`}
            >
              {co}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              const v = prompt("会社名を入力");
              if (v?.trim()) onChange("company", v.trim());
            }}
            className="press rounded-full px-2 py-0.5 text-[12px] text-label2"
          >
            ＋
          </button>
        </span>
        {c.thumbs.map((t, i) => (
          <a key={i} href={t} target="_blank" rel="noreferrer" className="press">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={t} alt="" className="h-7 w-10 rounded-md object-cover ring-1 ring-sep/20" />
          </a>
        ))}
        <span className="ml-auto flex items-center gap-3 text-[13px]">
          {others.length > 0 && (
            <select
              value=""
              onChange={(e) => e.target.value && onMerge(Number(e.target.value))}
              className="ios-select bg-transparent text-accent outline-none"
            >
              <option value="">別の人とまとめる</option>
              {others.map((o) => (
                <option key={o.key} value={o.key}>
                  → {o.label}
                </option>
              ))}
            </select>
          )}
          <button onClick={onRemove} className="text-ios-red">
            削除
          </button>
        </span>
      </div>

      <FieldList compact fields={ENTRY_FIELDS} get={(k) => getField(c.f, k)} set={onChange} required={["name_kanji", "source"]} />

      {c.checked && (
        <div className={`animate-fade-up rounded-2xl p-3 text-[14px] ${dup ? "bg-ios-orange/10" : "bg-ios-green/10"}`}>
          {dup ? (
            <>
              <p className="mb-2 flex items-center gap-1.5 font-semibold text-ios-orange">
                {Icon.warn("h-4 w-4")}似ている人がいます（{c.hits.length}件）
              </p>
              <ul className="card">
                {c.hits.map((h, i) => (
                  <li key={i} className="row px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-fill/[0.12] px-1.5 text-[11px] text-label2">
                        {h.where}
                        {h.row ? ` ${h.row}行目` : ""}
                      </span>
                      {h.id ? (
                        <Link href={`/applicants/${h.id}`} className="font-medium text-accent">
                          {h.name}
                        </Link>
                      ) : (
                        <span className="font-medium">{h.name}</span>
                      )}
                      <span className="text-label2">{h.phone}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {h.matches.map((m) => (
                        <span key={m} className="rounded-full bg-ios-orange/15 px-2 text-[11px] font-medium text-ios-orange">
                          {m}一致
                        </span>
                      ))}
                      {h.reds?.length ? (
                        <span className="rounded-full bg-ios-red/15 px-2 text-[11px] font-medium text-ios-red">
                          赤字: {h.reds.join("・")}
                        </span>
                      ) : null}
                    </div>
                    {h.info && <p className="mt-1 text-[12px] text-label2">{h.info}</p>}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="flex items-center gap-1.5 font-semibold text-green-700 dark:text-green-300">
              {Icon.check("h-4 w-4")}
              {c.sheetErr ? "アプリ内は重複なし（スプシは未確認）" : "重複なし"}
            </p>
          )}
          {c.sheetErr && <p className="mt-1 text-[12px] text-ios-red">スプシ確認できず: {c.sheetErr}</p>}
        </div>
      )}
      {c.error && <p className="px-4 text-[14px] text-ios-red">{c.error}</p>}

      <div className="flex justify-end gap-2">
        <button onClick={onRegister} disabled={c.saving} className="btn bg-accent px-6 text-white">
          {c.saving ? "登録中…" : c.checking ? "確認中…" : "登録"}
        </button>
      </div>
    </section>
  );
}

// 応募段階（一次通過前）の一覧
function RecentEntries({ reload }: { reload: number }) {
  const [rows, setRows] = useState<Applicant[]>([]);
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(async () => {
      let query = supabase
        .from("applicants")
        .select("*")
        .eq("pass_first", false)
        // 脱落・不採用と、応募日がない人は出さない（採用管理には残る）
        .eq("active", true)
        .not("apply_date", "is", null)
        .neq("apply_date", "")
        .order("created_at", { ascending: false })
        .limit(50);
      const f = searchFilter(q);
      if (f) query = query.or(f);
      const { data, error } = await query;
      setErr(error ? `読み込みエラー: ${error.message}` : null);
      setRows((data ?? []) as Applicant[]);
    }, 300);
    return () => clearTimeout(t);
  }, [q, reload]);

  return (
    <section className="space-y-2">
      <label className="flex items-center gap-2 rounded-xl bg-fill/[0.12] px-3 py-2 text-label2">
        {Icon.search()}
        <ImeInput
          value={q}
          onValue={setQ}
          placeholder="検索"
          className="w-full bg-transparent text-[16px] text-label outline-none placeholder:text-label2"
        />
      </label>
      {err && <p className="rounded-2xl bg-ios-red/10 px-4 py-2.5 text-[14px] text-ios-red">{err}</p>}
      {rows.length > 0 && (
        <ul className="card">
          {rows.map((a) => (
            <li key={a.id} className={`row ${areaRow(a.location)}`}>
              <Link href={`/applicants/${a.id}`} className="flex items-center gap-3 py-2.5 pl-4 pr-3 active:bg-fill/[0.12]">
                <span className={`h-2 w-2 shrink-0 rounded-full ${areaDot(a.location)}`} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] font-medium">
                    {a.name_kanji || a.name_kana}
                    <AgeGender age={a.age} gender={a.gender} />
                  </p>
                  <p className="truncate text-[13px] text-label2">
                    {[a.apply_date, a.location, a.source, a.job_title || a.desired_job].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {!a.active && <span className="text-[12px] font-medium text-ios-red">{endLabel(a)}</span>}
                <SmsButton p={a as never} />
                <span className="text-label3">{Icon.chevron()}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!err && rows.length === 0 && <p className="py-6 text-center text-[15px] text-label3">該当なし</p>}
    </section>
  );
}
