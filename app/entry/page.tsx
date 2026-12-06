"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import TimeTreeButton from "@/components/TimeTreeButton";
import {
  supabase,
  AREAS,
  ENTRY_FIELDS,
  normName,
  normKana,
  normPhone,
  type Applicant,
  type EntryData,
} from "@/lib/supabase";

const field =
  "w-full rounded-lg border px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-gray-300";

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

// 画像を長辺1600pxのJPEGに縮小してbase64化（送信サイズ対策）
async function toJpeg(file: File): Promise<{ media_type: "image/jpeg"; data: string }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/jpeg", 0.85);
  return { media_type: "image/jpeg", data: url.split(",")[1] };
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
    .select("id,name_kanji,name_kana,phone,age,residence,stage,active,source,apply_date")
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
        info: [a.stage, a.active ? "" : "脱落", a.source].filter(Boolean).join(" / "),
        matches: m,
      };
    })
    .filter((h) => h.matches.length);
}

export default function EntryPage() {
  const [f, setF] = useState<EntryData>({ apply_date: today() });
  const [reading, setReading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [hits, setHits] = useState<Hit[]>([]);
  const [sheetErr, setSheetErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function upd(k: keyof EntryData, v: string) {
    setF((p) => ({ ...p, [k]: v }));
    setChecked(false);
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setReading(true);
    setMsg(null);
    try {
      const images = await Promise.all([...files].map(toJpeg));
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "読み取り失敗");
      const d = j.data as Record<string, string>;
      const next: EntryData = { ...f };
      for (const [k, v] of Object.entries(d)) if (v) (next as Record<string, string>)[k] = v;
      if (!d.apply_date) next.apply_date = f.apply_date || today();
      setF(next);
      await check(next);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setReading(false);
    }
  }

  async function check(data = f) {
    setChecking(true);
    setSheetErr(null);
    const app = await findInApp(data);
    let sheet: Hit[] = [];
    try {
      const res = await fetch("/api/sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check", data }),
      });
      const j = await res.json();
      if (j.error) setSheetErr(j.detail ? `${j.error} / ${j.detail}` : j.error);
      else sheet = (j.hits ?? []).map((h: Hit) => ({ ...h, where: "応募管理スプシ" }));
    } catch {
      setSheetErr("スプシに接続できませんでした");
    }
    const all = [...sheet, ...app].sort((a, b) => b.matches.length - a.matches.length);
    setHits(all);
    setChecked(true);
    setChecking(false);
  }

  async function register() {
    if (!f.name_kanji?.trim()) {
      setMsg({ ok: false, text: "名前は必須です" });
      return;
    }
    setSaving(true);
    setMsg(null);
    const payload = Object.fromEntries(
      Object.entries(f).map(([k, v]) => [k, k === "phone" ? normPhone(v) || null : v?.trim() || null])
    );
    const { error } = await supabase
      .from("applicants")
      .insert({ ...payload, stage: "応募", active: true, sources: "応募管理アプリ" });
    if (error) {
      setSaving(false);
      setMsg({ ok: false, text: error.message });
      return;
    }
    let sheetNote = "";
    try {
      const res = await fetch("/api/sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "append", data: { ...f, phone: normPhone(f.phone) } }),
      });
      const j = await res.json();
      sheetNote = j.error ? `（スプシ追記失敗: ${j.error}）` : `・スプシ${j.row}行目に追記`;
    } catch {
      sheetNote = "（スプシ追記失敗）";
    }
    setSaving(false);
    setMsg({ ok: true, text: `${f.name_kanji} を登録しました${sheetNote}` });
    setF({ apply_date: today() });
    setHits([]);
    setChecked(false);
  }

  const dup = hits.length > 0;

  return (
    <div className="space-y-5 pb-6">
      <h1 className="text-lg font-bold">応募管理</h1>
      <TimeTreeButton />

      {msg && (
        <p className={`rounded-lg p-3 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-rose-50 text-rose-700"}`}>
          {msg.text}
        </p>
      )}

      {/* スクショ読み取り */}
      <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed bg-white p-6 text-center shadow-sm">
        <span className="text-base font-medium">{reading ? "読み取り中..." : "📷 応募のスクショをアップロード"}</span>
        <span className="text-xs text-gray-400">複数枚OK。読み取った内容は下で直せます</span>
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

      {/* 入力フォーム */}
      <section className="rounded-xl border bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs text-gray-500">大阪 or 東京</span>
            <select value={f.location ?? ""} onChange={(e) => upd("location", e.target.value)} className={field}>
              <option value="">未選択</option>
              {AREAS.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs text-gray-500">応募日</span>
            <input value={f.apply_date ?? ""} onChange={(e) => upd("apply_date", e.target.value)} className={field} />
          </label>
          {ENTRY_FIELDS.map((x) => (
            <label key={x.key} className={`block ${x.multiline ? "sm:col-span-2" : ""}`}>
              <span className="text-xs text-gray-500">{x.label}</span>
              {x.multiline ? (
                <textarea value={f[x.key] ?? ""} onChange={(e) => upd(x.key, e.target.value)} rows={3} className={field} />
              ) : (
                <input
                  type={x.type ?? "text"}
                  inputMode={x.type === "number" ? "numeric" : undefined}
                  value={f[x.key] ?? ""}
                  onChange={(e) => upd(x.key, e.target.value)}
                  className={field}
                />
              )}
            </label>
          ))}
        </div>
      </section>

      {/* 重複チェック結果 */}
      {checked && (
        <section
          className={`rounded-xl border p-4 shadow-sm ${dup ? "border-amber-300 bg-amber-50" : "border-green-300 bg-green-50"}`}
        >
          {dup ? (
            <>
              <p className="mb-2 font-semibold text-amber-800">⚠ 似ている人がいます（{hits.length}件）</p>
              <ul className="space-y-2">
                {hits.map((h, i) => (
                  <li key={i} className="rounded-lg bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-gray-100 px-1.5 text-xs text-gray-600">
                        {h.where}
                        {h.row ? ` ${h.row}行目` : ""}
                      </span>
                      {h.id ? (
                        <Link href={`/applicants/${h.id}`} className="font-medium underline">
                          {h.name}
                        </Link>
                      ) : (
                        <span className="font-medium">{h.name}</span>
                      )}
                      <span className="text-gray-500">{h.phone}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {h.matches.map((m) => (
                        <span key={m} className="rounded-full bg-amber-100 px-2 text-xs text-amber-800">
                          {m}一致
                        </span>
                      ))}
                      {h.reds?.length ? (
                        <span className="rounded-full bg-rose-100 px-2 text-xs font-medium text-rose-700">
                          赤字: {h.reds.join("・")}
                        </span>
                      ) : null}
                    </div>
                    {h.info && <p className="mt-1 text-xs text-gray-500">{h.info}</p>}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="font-semibold text-green-800">{sheetErr ? "✓ アプリ内は重複なし（スプシは未確認）" : "✓ 重複なし"}</p>
          )}
          {sheetErr && <p className="mt-2 text-xs text-rose-600">スプシ確認できず: {sheetErr}</p>}
        </section>
      )}

      <div className="sticky bottom-0 -mx-4 flex gap-3 border-t bg-white/95 px-4 py-3 backdrop-blur">
        <button
          onClick={() => check()}
          disabled={checking || reading}
          className="rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-40"
        >
          {checking ? "確認中..." : "重複チェック"}
        </button>
        <button
          onClick={register}
          disabled={!checked || saving || checking}
          className={`flex-1 rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-40 ${
            dup ? "bg-amber-600" : "bg-gray-900"
          }`}
        >
          {saving ? "登録中..." : dup ? "別人なので登録" : "登録"}
        </button>
      </div>

      <RecentEntries />
    </div>
  );
}

// 応募段階（一次通過前）の一覧
function RecentEntries() {
  const [rows, setRows] = useState<Applicant[]>([]);
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(async () => {
      let query = supabase
        .from("applicants")
        .select("id,name_kanji,phone,source,desired_job,apply_date,location,active,stage")
        .eq("pass_first", false)
        .order("created_at", { ascending: false })
        .limit(50);
      if (q.trim()) {
        const s = q.trim();
        query = query.or(`name_kanji.ilike.*${s}*,name_kana.ilike.*${s}*,phone.ilike.*${s}*`);
      }
      const { data } = await query;
      setRows((data ?? []) as Applicant[]);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-gray-500">応募者（一次通過前）</h2>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前・電話で検索" className={field} />
      <ul className="divide-y rounded-xl border bg-white shadow-sm">
        {rows.map((a) => (
          <li key={a.id}>
            <Link href={`/applicants/${a.id}`} className="flex items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{a.name_kanji}</p>
                <p className="truncate text-xs text-gray-500">
                  {[a.apply_date, a.location, a.source, a.desired_job].filter(Boolean).join(" / ")}
                </p>
              </div>
              {!a.active && <span className="text-xs text-rose-600">脱落</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
