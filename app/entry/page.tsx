"use client";

import { useMe } from "@/lib/use-me";
import { ImeInput } from "@/components/ImeInput";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import TimeTreeButton from "@/components/TimeTreeButton";
import FieldList from "@/components/FieldList";
import { AgeGender, Busy, Co, Icon, PageHeader, useUndo } from "@/components/ui";
import SwipeRow from "@/components/SwipeRow";
import SmsButton from "@/components/SmsSheet";
import { slotStart, ttNote, ttTitle } from "@/lib/messages";
import { autoExclude, findInApp, sameHit, type Hit } from "@/lib/dup";
import { GuysAlert } from "@/components/GuysAlert";
import type { GuysHit } from "@/lib/guys";
import {
  supabase,
  ENTRY_FIELDS,
  JOBS,
  fieldPatch,
  todayYmd,
  getField,
  prefOf,
  type TextKey,
  COMPANIES,
  ENTRY_AREAS,
  fitOption,
  jobShort,
  searchFilter,
  type Applicant,
  type EntryData,
  endLabel,
  areaRow,
  areaDot,
} from "@/lib/supabase";



type Tile = { media_type: "image/jpeg"; data: string; label?: string };
// 画像をAIに送る形にする。縦長のスクショは縮めると数字がつぶれて読み間違えるので、
// 幅はそのまま（最大1568px）で上から順に分割する（つなぎ目は少し重ねる）。表示用の小さい画像も作る
async function toJpeg(file: File, n: number, quality = 0.85): Promise<{ url: string; tiles: Tile[] }> {
  const bmp = await createImageBitmap(file);
  const draw = (sx: number, sy: number, sw: number, sh: number, w: number, h: number, q: number) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d")!.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
    return c.toDataURL("image/jpeg", q);
  };
  const ts = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
  const url = draw(0, 0, bmp.width, bmp.height, Math.round(bmp.width * ts), Math.round(bmp.height * ts), 0.7);
  const scale = Math.min(1, 1568 / bmp.width);
  const W = Math.round(bmp.width * scale);
  const H = Math.round(bmp.height * scale);
  const step = 1568 - 160; // 160pxずつ重ねる
  const count = H <= 1568 ? 1 : Math.ceil((H - 1568) / step) + 1;
  const tiles: Tile[] = [];
  for (let i = 0; i < count; i++) {
    const y = Math.min(i * step, Math.max(0, H - 1568));
    const h = Math.min(1568, H);
    const d = draw(0, y / scale, bmp.width, h / scale, W, h, quality);
    tiles.push({ media_type: "image/jpeg", data: d.split(",")[1], label: count > 1 ? `写真${n} の ${i + 1}/${count}` : `写真${n}` });
  }
  return { url, tiles };
}


type Card = {
  dateEdited?: boolean; // 応募日を手で変えた（変えていなければ保存した日にする）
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
  warn?: string; // 読み取りの確認（電話番号が2回の読み取りで違った など）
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

const STORE = "entry-cards-v1";
let seq = 1;
const newCard = (f: EntryData = {}, thumbs: string[] = []): Card => ({
  key: seq++,
  f: { apply_date: todayYmd(), company: "Antrace", ...f },
  thumbs,
  hits: [],
});
const isBlank = (c: Card) => !c.done && Object.entries(c.f).every(([k, v]) => k === "apply_date" || k === "company" || !v);

export default function EntryPage() {
  const me = useMe(); // リーダーは見るだけ
  const [cards, setCards] = useState<Card[]>([]); // 手入力はめったにないので最初は出さない
  const [reading, setReading] = useState(false);
  const [sec, setSec] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bulk, setBulk] = useState(false);
  const [reload, setReload] = useState(0);
  const [hint, setHint] = useState(""); // 読み取りへのひとこと指示（例：全部スポジョバ）

  // 入力中・登録中のカードを端末に保存（タブ移動・ブラウザバック・アプリを閉じても戻せる）
  const restored = useRef(false);
  useEffect(() => {
    restored.current = true;
    let saved: Card[] = [];
    try {
      saved = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    } catch {}
    if (!saved.length) return;
    seq = Math.max(seq, ...saved.map((c) => c.key + 1));
    setCards(saved.map((c) => ({ ...c, thumbs: c.thumbs ?? [], checking: false })));
    // 登録中のまま閉じたカード：アプリに入ったか確かめる
    for (const c of saved.filter((c) => c.saving))
      findInApp(c.f).then((hits) => {
        const ok = hits.some((h) => sameHit(h) && Date.now() - new Date(h.created_at ?? 0).getTime() < 3 * 3600000); // さっき登録された分
        if (ok) setCards((cs) => cs.filter((o) => o.key !== c.key)); // 完了済みなら何も出さずに消す
        else patch(c.key, { saving: false, error: "登録が完了していない可能性があります。もう一度「登録」を押してください" });
        setReload((r) => r + 1);
      });
  }, []);
  useEffect(() => {
    if (!restored.current) return;
    const keep = cards.filter((c) => !c.done && (!isBlank(c) || c.thumbs.length)); // 登録済みは下の一覧にあるので残さない
    try {
      localStorage.setItem(STORE, JSON.stringify(keep));
    } catch {
      try {
        localStorage.setItem(STORE, JSON.stringify(keep.map((c) => ({ ...c, thumbs: [] })))); // 容量オーバーなら画像なしで
      } catch {}
    }
  }, [cards]);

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
      // 送れる大きさ（約4MB）に収まるまで画質を下げる
      let images: { url: string; tiles: Tile[] }[] = [];
      for (const q of [0.85, 0.7, 0.55]) {
        images = await Promise.all([...files].map((f, i) => toJpeg(f, i + 1, q)));
        if (images.reduce((n, im) => n + im.tiles.reduce((m, t) => m + t.data.length, 0), 0) < 3.6e6) break;
      }
      const tiles = images.flatMap((im) => im.tiles);
      const owner = images.flatMap((im, i) => im.tiles.map(() => i)); // 分割した画像 → 元の写真
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images: tiles, hint }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "読み取り失敗");
      const people = j.people as (Record<string, string> & { images: number[] })[];
      if (!people.length) throw new Error("人の情報が見つかりませんでした");
      const added = people.map(({ images: idx, phone_warn, ...d }) => {
        const f: EntryData = {};
        for (const [k, v] of Object.entries(d)) {
          if (!v) continue;
          const spec = ENTRY_FIELDS.find((x) => x.key === k);
          (f as Record<string, string>)[k] = spec?.options ? fitOption(v, spec.options) : v;
        }
        delete f.apply_date; // 応募日＝アプリに入れた日（画像の応募日は使わない）
        if (f.location && !ENTRY_AREAS.includes(f.location)) delete f.location; // 大阪・東京以外は空に
        f.company = fitOption(f.company, COMPANIES) || "Antrace";
        if (f.job_title) f.desired_job = jobShort(f.job_title); // スプシ用の短い表記（音楽の編集などは職種名のまま）
        if (f.address) f.residence = prefOf(f.address) || f.address; // スプシ「住まい」用の都道府県
        const thumbs = [...new Set((idx ?? []).map((i) => owner[i]).filter((i) => i !== undefined))].map((i) => images[i].url);
        return { ...newCard(f, thumbs), warn: phone_warn || undefined };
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
      const j = await res.json().catch(() => ({ error: `スプシ確認の応答がありません（${res.status}）` }));
      if (j.error) sheetErr = j.detail ? `${j.error} / ${j.detail}` : j.error;
      else sheet = (j.hits ?? []).map((h: Hit) => ({ ...h, where: "応募管理スプシ" }));
    } catch {
      sheetErr = "スプシに接続できませんでした";
    }
    const hits = [...sheet, ...app].sort((a, b) => b.matches.length - a.matches.length);
    patch(card.key, { checking: false, checked: true, hits, sheetErr });
    return { hits, sheetErr };
  }

  // 登録ボタン：サーバーに頼んで最後まで進めてもらう（アプリを閉じても・別サイトを開いても止まらない）
  async function register(card: Card, slot = 0, manualExclude = false) {
    const exclude = autoExclude(card.f) ?? (manualExclude ? "手動" : null);
    const f = card.dateEdited && card.f.apply_date ? card.f : { ...card.f, apply_date: todayYmd() }; // 応募日＝保存した日
    if (!f.name_kanji?.trim() && !f.name_kana?.trim()) {
      patch(card.key, { error: "名前（漢字かカナ）は必須です" });
      return;
    }
    patch(card.key, { saving: true, error: undefined, done: undefined });
    // 40秒たっても返事がなければ待つのをやめる（サーバー側は最後まで続く）
    const slow = setTimeout(() => {
      patch(card.key, { saving: false, done: `${f.name_kanji || f.name_kana}：登録を受け付けました（スプシ・TimeTreeは裏で進めています）` });
      setReload((r) => r + 1);
    }, 40000);
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: JSON.stringify(f).length < 50000, // ページを離れても送信を続ける
        body: JSON.stringify({
          f,
          start: slotStart(slot),
          exclude,
          known: card.checked ? { hits: card.hits, sheetErr: card.sheetErr ?? null } : undefined,
        }),
      });
      const j = await res.json();
      if (j.error) patch(card.key, { saving: false, error: j.error });
      else
        patch(card.key, {
          saving: false,
          done: j.done,
          tt: j.tt,
          ttFailed: j.ttFailed,
          ...(j.hits ? { hits: j.hits, checked: true, sheetErr: j.sheetErr } : {}),
        });
    } catch {
      // 画面を離れて通信が切れただけなら、サーバー側では続いている
      patch(card.key, { saving: false, error: "結果を受け取れませんでした（登録は裏で進んでいる可能性があります。下の一覧で確認してください）" });
    }
    clearTimeout(slow);
    setReload((r) => r + 1);
  }

  // まとめて登録（同時に送る。TimeTreeは10分ずつずらす）
  async function registerAll() {
    setBulk(true);
    await Promise.all(cards.filter((c) => !c.done && !c.saving).map((c, i) => register(c, i)));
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
      {me?.leader && <p className="rounded-2xl bg-ios-orange/10 px-4 py-2.5 text-[14px] text-ios-orange">閲覧のみ：応募者の登録・一次前の操作は管理者が行います</p>}
      <fieldset disabled={!!me?.leader} className="min-w-0 space-y-5">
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
          placeholder="読み取りへの指示"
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
          onChange={(k, v) => patch(c.key, { f: { ...c.f, ...fieldPatch(k as TextKey, v) } as EntryData, checked: false, ...(k === "apply_date" ? { dateEdited: true } : {}), ...(k === "phone" ? { warn: undefined } : {}) })}
          onCheck={() => check(c)}
          onRegister={() => register(c)}
          onExclude={() => register(c, 0, true)}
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
          <button onClick={registerAll} disabled={bulk} aria-busy={bulk} className="btn-primary">
            <Busy busy={bulk}>{`${ready}人をまとめて登録`}</Busy>
          </button>
        </div>
      )}

      <RecentEntries reload={reload} />
      </fieldset>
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
  onExclude,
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
  onExclude: () => void;
  onMerge: (to: number) => void;
  onRemove: () => void;
  onRetryTT: () => void;
}) {
  const dup = c.hits.length > 0;
  const [guys, setGuys] = useState<GuysHit[]>([]);
  const auto = autoExclude(c.f) ?? guys[0]?.kind ?? null; // ガイズ・ブラックリストの人も対象外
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
                        <Link href={`/entry/${h.id}`} className="font-medium text-accent">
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
      <GuysAlert p={c.f} onHits={setGuys} />
      {c.warn && <p className="px-4 text-[14px] font-semibold text-ios-orange">⚠ {c.warn}</p>}
      {c.error && <p className="px-4 text-[14px] text-ios-red">{c.error}</p>}

      <div className="flex justify-end gap-2">
        {auto ? (
          // 36歳以上・英語の名前は無条件で対象外
          <button onClick={onRegister} disabled={c.saving} aria-busy={c.saving} className="btn bg-ios-red px-6 text-white">
            <Busy busy={c.saving}>{`対象外（${auto}）で登録`}</Busy>
          </button>
        ) : (
          <>
            <button onClick={onExclude} disabled={c.saving} className="btn bg-fill/[0.15] px-5 text-ios-red">
              対象外
            </button>
            <button onClick={onRegister} disabled={c.saving} aria-busy={c.saving || c.checking} className="btn bg-accent px-6 text-white">
              <Busy busy={c.saving || c.checking}>登録</Busy>
            </button>
          </>
        )}
      </div>
    </section>
  );
}

// 応募段階（一次通過前）の一覧
function RecentEntries({ reload }: { reload: number }) {
  const [rows, setRows] = useState<Applicant[]>([]);
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const undo = useUndo();
  useEffect(() => {
    const t = setTimeout(async () => {
      const make = (hide: boolean) => {
        let query = supabase.from("applicants").select("*").order("created_at", { ascending: false }).limit(200);
        // 一次通過して、最終面接（クロ面）の結果がまだの人だけ（検索したときは全員）
        if (!q.trim())
          query = query.eq("pass_first", true).eq("active", true).or("hired.is.null,hired.eq.false").or("close_result.is.null,close_result.eq.");
        // アーカイブした人は出さない（検索したときは出す）
        if (hide && !q.trim()) query = query.is("archived_at", null);
        const f = searchFilter(q);
        if (f) query = query.or(f);
        return query;
      };
      let { data, error } = await make(true);
      if (error && /archived_at/.test(error.message)) ({ data, error } = await make(false)); // SQL未実行でも一覧は出す
      setErr(error ? `読み込みエラー: ${error.message}` : null);
      setRows((data ?? []) as Applicant[]);
    }, 300);
    return () => clearTimeout(t);
  }, [q, reload, tick]);

  const archive = async (a: Applicant, on: boolean) => {
    const prev = rows;
    if (on && !q.trim()) setRows(rows.filter((r) => r.id !== a.id));
    // 対応中と連動：アーカイブ→対応中からも外す／戻す→対応中にも戻す（一次の日時が入っている人は対応中には戻さない）
    const { error } = await supabase
      .from("applicants")
      .update(on ? { archived_at: new Date().toISOString(), in_call: false, next_call_at: null } : { archived_at: null, in_call: !a.first_at })
      .eq("id", a.id);
    if (error) {
      setRows(prev);
      alert(/archived_at/.test(error.message) ? "先にSupabaseで 014_archive.sql を実行してください" : error.message);
      return;
    }
    setTick((t) => t + 1);
    if (on)
      undo.show(`${a.name_kanji || a.name_kana || ""}をアーカイブ`, async () => {
        await supabase.from("applicants").update({ archived_at: null, in_call: a.in_call, next_call_at: a.next_call_at }).eq("id", a.id);
        setTick((t) => t + 1);
      });
  };

  return (
    <section className="space-y-2">
      {undo.node}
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
      {!q.trim() && <p className="px-1 text-[12px] text-label3">一次通過した人（最終面接の結果待ち）。一次前は「対応中」、最終面接が終わったら「採用管理」へ（検索すると全員出ます）</p>}
      {rows.length > 0 && (
        <ul className="card">
          {rows.map((a) => (
            <SwipeRow
              key={a.id}
              className="row"
              onAction={() => archive(a, !a.archived_at)}
              label={a.archived_at ? "戻す" : "アーカイブ"}
              color={a.archived_at ? "#34c759" : "#ff9500"}
            >
              <Link href={`/entry/${a.id}`} className={`flex items-center gap-3 py-2.5 pl-4 pr-3 hl ${areaRow(a.location)}`}>
                <span className={`h-2 w-2 shrink-0 rounded-full ${areaDot(a.location)}`} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] font-medium">
                    {a.name_kanji || a.name_kana}
                    <AgeGender age={a.age} gender={a.gender} />
                    <Co a={a} />
                    {a.name_kanji && a.name_kana && <span className="ml-1.5 text-[12px] font-normal text-label3">{a.name_kana}</span>}
                  </p>
                  <p className="truncate text-[13px] text-label2">
                    {a.archived_at && <span className="mr-1 font-semibold text-ios-orange">アーカイブ済</span>}
                    {[a.apply_date, a.location, a.source, a.job_title || a.desired_job].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {!a.active && <span className="text-[12px] font-medium text-ios-red">{endLabel(a)}</span>}
                <SmsButton p={a as never} />
                <span className="text-label3">{Icon.chevron()}</span>
              </Link>
            </SwipeRow>
          ))}
        </ul>
      )}
      {!err && rows.length === 0 && <p className="py-6 text-center text-[15px] text-label3">該当なし</p>}
    </section>
  );
}
