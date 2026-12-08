"use client";

import { useState } from "react";
import {
  supabase,
  MAIN_FIELDS,
  H2_FIELDS,
  H3_FIELDS,
  STEPS,
  applyStep,
  deriveStage,
  fieldPatch,
  fitOption,
  fromIsoDate,
  fromIsoDateTime,
  getField,
  normKana,
  normName,
  normPhone,
  toIsoDate,
  toIsoDateTime,
  type Applicant,
  type FieldSpec,
  type StepKey,
  type TextKey,
} from "@/lib/supabase";
import { ImeTextarea } from "@/components/ImeInput";
import { Busy, Icon, Spinner, useDone } from "@/components/ui";

type Parsed = {
  name_kanji: string;
  name_kana: string;
  phone: string;
  age: string;
  updates: { key: string; value: string }[];
  steps: StepKey[];
};
type Change = { key: TextKey; label: string; section: string; from: string; to: string; on: boolean };

const SPECS: [string, FieldSpec[]][] = [
  ["① 一次面談", MAIN_FIELDS],
  ["② 二次面接", H2_FIELDS],
  ["③ 合格連絡", H3_FIELDS],
];
const IDENTITY: TextKey[] = ["name_kanji", "name_kana", "phone"];

// AIの値を入力欄の形にそろえる（合わない選択肢は捨てる）
function normalize(spec: FieldSpec, v: string): string {
  const raw = v.trim();
  if (!raw) return "";
  if (spec.kind === "select") {
    const hit = fitOption(raw, spec.options ?? []);
    return spec.options?.includes(hit) ? hit : "";
  }
  if (spec.kind === "date") return toIsoDate(raw) ? fromIsoDate(toIsoDate(raw)) : raw;
  if (spec.kind === "datetime") return toIsoDateTime(raw) ? fromIsoDateTime(toIsoDateTime(raw)) : raw;
  if (spec.kind === "tel") return normPhone(raw);
  return raw;
}

function buildChanges(a: Applicant, p: Parsed): Change[] {
  const out: Change[] = [];
  for (const u of p.updates) {
    const hit = SPECS.flatMap(([section, fs]) => fs.map((f) => [section, f] as const)).find(([, f]) => f.key === u.key);
    if (!hit) continue;
    const [section, spec] = hit;
    const from = getField(a, spec.key) ?? "";
    let to = normalize(spec, u.value);
    if (!to || to === from) continue;
    if (IDENTITY.includes(spec.key) && from) continue; // 名前・電話は空のときだけ
    if (spec.kind === "textarea" && from && !from.includes(to)) to = `${from}\n${to}`; // メモ欄は追記
    else if (spec.kind === "textarea" && from.includes(to)) continue;
    if (out.some((c) => c.key === spec.key)) continue;
    out.push({ key: spec.key, label: spec.label, section, from, to, on: true });
  }
  return out;
}

// 文面に出てくる人をアプリから探す
async function findPeople(p: Parsed): Promise<Applicant[]> {
  const ors: string[] = [];
  const phone = normPhone(p.phone);
  if (phone.length >= 10) ors.push(`phone.eq.${phone}`);
  const n = normName(p.name_kanji);
  if (n.length >= 2) ors.push(`name_kanji.ilike.*${[...n].join("*")}*`);
  const k = normKana(p.name_kana);
  if (k.length >= 3) {
    ors.push(`name_kana.ilike.*${[...k].join("*")}*`);
    const hira = k.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
    ors.push(`name_kana.ilike.*${[...hira].join("*")}*`);
  }
  if (!ors.length) return [];
  const { data } = await supabase.from("applicants").select("*").or(ors.join(",")).limit(20);
  const score = (a: Applicant) =>
    (phone && normPhone(a.phone) === phone ? 4 : 0) +
    (n && normName(a.name_kanji) === n ? 2 : 0) +
    (k && normKana(a.name_kana) === k ? 2 : 0) +
    (p.age && a.age === p.age ? 1 : 0) +
    (a.active ? 0.5 : 0);
  return ((data ?? []) as Applicant[]).filter((a) => score(a) >= 2).sort((x, y) => score(y) - score(x));
}

// 面談メモを貼り付けて、該当者の項目に自動で振り分けて保存する
export default function NotesImport({
  a,
  variant,
  onSaved,
}: {
  a?: Applicant; // 詳細画面ではその人に固定
  variant: "row" | "header";
  onSaved: (next: Applicant, keys: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"" | "read" | "save">("");
  const [saved, flash] = useDone();
  const [err, setErr] = useState<string | null>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [people, setPeople] = useState<Applicant[]>([]);
  const [target, setTarget] = useState<Applicant | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [steps, setSteps] = useState<{ key: StepKey; label: string; on: boolean }[]>([]);

  function pick(t: Applicant, p: Parsed) {
    setTarget(t);
    setChanges(buildChanges(t, p));
    setSteps(
      STEPS.filter((s) => p.steps.includes(s.key) && !t[s.key]).map((s) => ({ key: s.key, label: s.label, on: true }))
    );
  }

  function reset() {
    setParsed(null);
    setTarget(null);
    setPeople([]);
    setChanges([]);
    setSteps([]);
    setErr(null);
  }

  async function read() {
    setBusy("read");
    setErr(null);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const j = await res.json();
      if (!res.ok || j.error) throw new Error(j.error ?? "読み取れませんでした");
      const p = j as Parsed;
      setParsed(p);
      if (a) {
        const { data } = await supabase.from("applicants").select("*").eq("id", a.id).single();
        pick((data as Applicant) ?? a, p);
      } else {
        const found = await findPeople(p);
        setPeople(found);
        if (found.length === 1) pick(found[0], p);
        else setTarget(null);
      }
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy("");
  }

  async function save() {
    if (!target) return;
    setBusy("save");
    setErr(null);
    let patch: Partial<Applicant> = {};
    for (const c of changes.filter((c) => c.on)) patch = { ...patch, ...(fieldPatch(c.key, c.to) as Partial<Applicant>) };
    const on = steps.filter((s) => s.on);
    if (on.length) {
      let next: Applicant = { ...target };
      for (const s of on) next = applyStep(next, STEPS.findIndex((x) => x.key === s.key), true);
      STEPS.forEach((s) => (patch[s.key] = next[s.key]));
      patch.stage = deriveStage(next);
    }
    const keys = Object.keys(patch);
    if (!keys.length) {
      setBusy("");
      return close();
    }
    const { error } = await supabase.from("applicants").update(patch).eq("id", target.id);
    setBusy("");
    if (error) return setErr(error.message);
    await flash(); // ✓を見せてから閉じる
    onSaved({ ...target, ...patch }, keys);
    setText("");
    close();
  }

  function close() {
    setOpen(false);
    reset();
  }

  const count = changes.filter((c) => c.on).length + steps.filter((s) => s.on).length;

  return (
    <>
      {variant === "row" ? (
        <button
          onClick={() => setOpen(true)}
          className="card press flex w-full items-center gap-3 px-4 py-3 text-left hl"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-accent text-white">{Icon.doc("h-[18px] w-[18px]")}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px]">文面から入力</span>
            <span className="block truncate text-[12px] text-label2">面談メモを貼り付けると、項目に振り分けて記録します</span>
          </span>
          <span className="text-label3">{Icon.chevron()}</span>
        </button>
      ) : (
        <button onClick={() => setOpen(true)} className="btn-glass px-3 py-1 text-[13px]">
          {Icon.doc()}
          文面
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <button aria-label="閉じる" onClick={() => !busy && close()} className="animate-fade-in absolute inset-0 bg-black/30" />
          <div className="animate-sheet-up relative flex max-h-[88vh] w-full max-w-md flex-col">
            <div className="glass flex min-h-0 flex-col overflow-hidden rounded-2.5xl">
              <div className="flex items-center px-4 pb-2 pt-3.5">
                <button onClick={() => (parsed ? reset() : close())} disabled={!!busy} className="text-[16px] text-accent">
                  {parsed ? "戻る" : "キャンセル"}
                </button>
                <p className="flex-1 text-center text-[16px] font-semibold">文面から入力</p>
                <span className="w-[4.5rem]" />
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
                {!parsed ? (
                  <>
                    {a && <p className="mb-2 text-[13px] text-label2">{a.name_kanji} さんに記録します</p>}
                    <ImeTextarea
                      value={text}
                      onValue={setText}
                      autoFocus
                      rows={10}
                      placeholder={"一次面談・二次面接・合格連絡のメモを貼り付け\n\n例）勤務日数：週5\n希望スタート日：1/4\n結果：クローズ\n金ネガ：なし"}
                      className="w-full resize-none rounded-xl bg-surface/80 p-3 text-[15px] leading-relaxed outline-none placeholder:text-label3"
                    />
                  </>
                ) : (
                  <div className="space-y-4">
                    {/* 記録する人 */}
                    {!a && (
                      <section>
                        <p className="section-title">記録する人</p>
                        {people.length ? (
                          <div className="card">
                            {people.map((x) => (
                              <button
                                key={x.id}
                                onClick={() => pick(x, parsed)}
                                className="row flex w-full items-center gap-3 px-4 py-2.5 text-left hl"
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[15px] font-medium">{x.name_kanji}</span>
                                  <span className="block truncate text-[12px] text-label2">
                                    {[x.name_kana, x.age && `${x.age}歳`, x.location, x.stage, !x.active && "終了"].filter(Boolean).join(" · ")}
                                  </span>
                                </span>
                                <span
                                  className={`flex h-[22px] w-[22px] items-center justify-center rounded-full ${
                                    target?.id === x.id ? "bg-accent text-white" : "border-[1.5px] border-fill/40"
                                  }`}
                                >
                                  {target?.id === x.id && Icon.check("h-3.5 w-3.5")}
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="card px-4 py-3 text-[14px] text-ios-red">
                            {parsed.name_kanji || parsed.name_kana || "名前"} に当てはまる人がアプリにいません
                          </p>
                        )}
                      </section>
                    )}

                    {target && (
                      <>
                        {!!steps.length && (
                          <section>
                            <p className="section-title">進捗</p>
                            <div className="flex flex-wrap gap-2">
                              {steps.map((s) => (
                                <button
                                  key={s.key}
                                  onClick={() => setSteps((ss) => ss.map((x) => (x.key === s.key ? { ...x, on: !x.on } : x)))}
                                  className={`press inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[14px] font-medium ${
                                    s.on ? "bg-ios-green text-white" : "bg-fill/[0.14] text-label2"
                                  }`}
                                >
                                  {s.on && Icon.check("h-3.5 w-3.5")}
                                  {s.label}
                                </button>
                              ))}
                            </div>
                          </section>
                        )}
                        <section>
                          <p className="section-title">記録する内容</p>
                          {changes.length ? (
                            <div className="card">
                              {changes.map((c) => (
                                <button
                                  key={c.key}
                                  onClick={() => setChanges((cs) => cs.map((x) => (x.key === c.key ? { ...x, on: !x.on } : x)))}
                                  className="row flex w-full items-start gap-3 px-4 py-2.5 text-left hl"
                                >
                                  <span
                                    className={`mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${
                                      c.on ? "bg-accent text-white" : "border-[1.5px] border-fill/40"
                                    }`}
                                  >
                                    {c.on && Icon.check("h-3.5 w-3.5")}
                                  </span>
                                  <span className={`min-w-0 flex-1 ${c.on ? "" : "opacity-40"}`}>
                                    <span className="block text-[12px] text-label2">
                                      {c.section} · {c.label}
                                    </span>
                                    <span className="block whitespace-pre-wrap break-words text-[15px]">{c.to}</span>
                                    {c.from && !c.to.startsWith(c.from) && (
                                      <span className="block truncate text-[12px] text-label3 line-through">{c.from}</span>
                                    )}
                                  </span>
                                </button>
                              ))}
                            </div>
                          ) : (
                            <p className="card px-4 py-3 text-[14px] text-label2">新しく記録する内容はありません</p>
                          )}
                        </section>
                      </>
                    )}
                  </div>
                )}
                {err && <p className="mt-3 text-[13px] text-ios-red">{err}</p>}
              </div>

              <div className="border-t border-sep/20 p-3">
                {!parsed ? (
                  <button onClick={read} disabled={!text.trim() || !!busy} className="btn-primary w-full py-3 text-[17px] disabled:opacity-50">
                    {busy === "read" ? (
                      <>
                        <Spinner className="h-4 w-4" />
                        読み取り中…
                      </>
                    ) : (
                      "読み取る"
                    )}
                  </button>
                ) : (
                  <button onClick={save} disabled={!target || !count || !!busy || saved} aria-busy={busy === "save" || saved} className="btn-primary w-full py-3 text-[17px] disabled:opacity-50">
                    <Busy busy={busy === "save"} done={saved}>
                      {target ? `${target.name_kanji} に${count}件を記録` : "記録する人を選んでください"}
                    </Busy>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
