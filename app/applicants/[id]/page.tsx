"use client";

import { ImeInput } from "@/components/ImeInput";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import {
  supabase,
  STEPS,
  MAIN_FIELDS,
  H2_FIELDS,
  H3_FIELDS,
  holdDays,
  isHold,
  needsCheck,
  applyStep,
  dropoutIndex,
  dropoutPhase,
  endText,
  endLabel,
  deriveStage,
  areaDot,
  getField,
  fieldPatch,
  toIsoDateTime,
  secondAt,
  toIsoDate,
  fromIsoDate,
  type EndType,
  type Applicant,
  type TextKey,
  PASSER_FIELDS,
  COMPANIES,
  coStaff,
  passerSheetValues,
} from "@/lib/supabase";
import FieldList from "@/components/FieldList";
import SmsButton, { PassSmsButton } from "@/components/SmsSheet";
import CallHistory from "@/components/CallHistory";
import Reschedule from "@/components/Reschedule";
import ContactPanel from "@/components/ContactPanel";
import { logCall } from "@/lib/calls";
import StartChip from "@/components/StartChip";
import NotesImport from "@/components/NotesImport";
import { isFire, isZoom, ttNote, ttTitle } from "@/lib/messages";
import { useMe } from "@/lib/use-me";
import { canEdit } from "@/lib/staff";
import { BlacklistButton } from "@/components/BlacklistButton";
import { GuysAlert } from "@/components/GuysAlert";
import StaffCard from "@/components/StaffCard";
import { Collapsible, Icon, PageHeader, Sheet, useToast, type SheetAction, coOf } from "@/components/ui";

// 段階に合わせて最初に開いておくヒアリング
function defaultOpen(a: Applicant): number {
  if (a.hired) return 2;
  if (a.visited || a.second_interview_at) return 1;
  return 0;
}

export default function ApplicantDetailPage() {
  const { id } = useParams<{ id: string }>();
  // どのタブから開いたか（一次通過前の人は応募管理/対応中の中で見る）
  const path = usePathname();
  const home = path.startsWith("/entry")
    ? { href: "/entry", label: "応募管理" }
    : path.startsWith("/calls")
      ? { href: "/calls", label: "対応中" }
      : { href: "/applicants", label: "採用管理" };
  const router = useRouter();
  const toast = useToast();

  const [a, setA] = useState<Applicant | null>(null);
  const me = useMe();
  const editable = canEdit(me, a); // リーダーはOB者が自分の人だけ編集できる
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [coSheet, setCoSheet] = useState(false);
  const press = useRef<ReturnType<typeof setTimeout>>();
  const [open, setOpen] = useState<Record<number, boolean>>({});

  // 自動保存：入力が止まって0.8秒後に、変わった項目だけ保存
  const pending = useRef<Partial<Applicant>>({});
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const aRef = useRef<Applicant | null>(null);
  aRef.current = a;
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const patch = pending.current;
    if (!Object.keys(patch).length) return;
    pending.current = {};
    const { error } = await supabase.from("applicants").update(patch).eq("id", id);
    if (error) return setError(error.message);
    toast.show("保存しました");
    // 一次通過した人は、④の項目を合格者スプシにも書く
    const cur = aRef.current;
    if (!cur?.pass_first) return;
    const { values, dates } = passerSheetValues({ ...cur, ...patch }, Object.keys(patch));
    if (!Object.keys(values).length) return;
    const r = await fetch("/api/sheet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "passerSet",
        data: {
          name_kanji: cur.name_kanji, name_kana: cur.name_kana, phone: cur.phone, gender: cur.gender, age: cur.age,
          source: cur.source, location: cur.location, apply_date: cur.apply_date, values, dates,
          job: patch.job_title ?? cur.job_title ?? cur.desired_job,
        },
      }),
    }).then((r) => r.json()).catch((e) => ({ error: (e as Error).message }));
    if (r.error) setError(`アプリには保存しました。合格者スプシ失敗: ${r.error}`);
    else if (r.failed?.length) setError(`合格者スプシに書けなかった項目: ${r.failed.join("・")}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const { data, error } = await supabase.from("applicants").select("*").eq("id", id).single();
      if (error) setError(error.message);
      else {
        setA(data as Applicant);
        setOpen({ [defaultOpen(data as Applicant)]: true });
      }
      setLoading(false);
    })();
  }, [id]);

  // 画面を離れるときに保存し忘れを防ぐ
  useEffect(() => {
    const h = () => void flush();
    window.addEventListener("pagehide", h);
    return () => {
      window.removeEventListener("pagehide", h);
      void flush();
    };
  }, [flush]);

  // 一次通過＋二次面接日時が決まったらTimeTreeに登録（大阪=紫・東京=黄色・2時間）
  // 日時が変わったら入れ直し、通過を外したら削除。操作したときだけ動く
  const ttDirty = useRef(false);
  const ttBusy = useRef(false);
  const syncTT = useCallback(
    async (x: Applicant, force = false) => {
      if (ttBusy.current) return;
      const when = secondAt(x);
      const iso = toIsoDateTime(when);
      const zoom = isZoom(x);
      const want = x.pass_first && iso ? (when ?? "") + (zoom ? "|zoom" : "") : "";
      const [uuid, at, z] = (x.tt_second ?? "").split("|");
      if (!want && !uuid) return;
      // 年の書き方が違うだけなら入れ直さない（Zoomを切り替えたらタイトルを変えるので入れ直す）
      if (!force && uuid && want && toIsoDateTime(secondAt({ ...x, second_interview_at: at })) === iso && (z === "zoom") === zoom) return;
      ttBusy.current = true;
      try {
        const items = want
          ? [
              {
                title: `${zoom ? "zoom" : ""}${ttTitle(x as never, isFire(x as never), false, true)}`, // 二次面接は(仮)なし・年齢の後に性別。Zoomは冒頭に「zoom」
                note: ttNote(x as never, true),
                start: new Date(`${iso}:00+09:00`).getTime(),
                minutes: 120,
                color: x.location === "東京" ? "yellow" : "purple",
              },
            ]
          : [];
        const r = await fetch("/api/timetree/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items, remove: uuid ? [uuid] : [] }),
        });
        const j = await r.json().catch(() => ({}));
        const res = j.results?.[0];
        if (!r.ok || (want && !res?.ok)) {
          toast.show(`TimeTree：${j.error ?? res?.error ?? "登録に失敗しました"}`);
          return;
        }
        const val = want ? `${res.uuid}|${want}` : null;
        const { error } = await supabase.from("applicants").update({ tt_second: val }).eq("id", x.id);
        if (error) setError(`TimeTreeの登録記録を保存できません：${error.message}`);
        setA((p) => (p ? { ...p, tt_second: val } : p));
        toast.show(want ? "TimeTreeに二次面接を登録しました" : "TimeTreeの二次面接を削除しました");
      } finally {
        ttBusy.current = false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  useEffect(() => {
    if (!a || !ttDirty.current) return;
    const t = setTimeout(() => {
      ttDirty.current = false;
      void syncTT(a);
    }, 1500);
    return () => clearTimeout(t);
  }, [a, syncTT]);

  function setText(key: TextKey, value: string) {
    if (!editableRef.current) return; // リーダーは自分の人だけ
    if (key === "second_interview_at") ttDirty.current = true;
    const fp = fieldPatch(key, value) as Partial<Applicant>;
    setA((p) => (p ? { ...p, ...fp } : p));
    pending.current = { ...pending.current, ...fp };
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 800);
  }

  async function patchNow(patch: Partial<Applicant>, msg: string) {
    if (!a) return;
    setA({ ...a, ...patch });
    const { error } = await supabase.from("applicants").update(patch).eq("id", a.id);
    if (error) {
      setError(error.message);
      setA(a);
    } else toast.show(msg);
  }

  // チェックはタップした瞬間に保存
  function toggleStep(index: number) {
    if (!a) return;
    const checked = !a[STEPS[index].key];
    const next = applyStep(a, index, checked);
    const patch: Partial<Applicant> = { stage: deriveStage(next) };
    STEPS.forEach((s) => (patch[s.key] = next[s.key]));
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(8);
    if (STEPS[index].key === "pass_first" || patch.pass_first !== a.pass_first) ttDirty.current = true;
    patchNow(patch, `${STEPS[index].label}を${checked ? "チェック" : "解除"}`);
    if (patch.pass_first !== a.pass_first) void pushFirstSheet(a, patch.pass_first ? "通過" : null);
  }

  // 一次通過前に「不採用」「保留」にしたら、TimeTreeの一次面談の予定にも「落ち：」「保留：」を付ける
  const setEnd = async (type: EndType | null) => {
    if (!a) return;
    await patchNow({ active: type === null, end_type: type, hold_since: null }, type ? `${type}にしました` : "進行中に戻しました");
    if (!a.pass_first && type === "不採用") {
      reasonSent.current = (a.dropout_reason ?? "").trim();
      void pushFirstTT(a.id, "落ち", a.dropout_reason);
      void pushFirstSheet(a, "落ち");
    }
    if (!a.pass_first && type === null && firstRes(a)) {
      void pushFirstTT(a.id, null);
      void pushFirstSheet(a, null);
    }
  };
  // スタートした後に辞めた人：退社日を入れて終わりにする（合格表の「退社」にも書く）
  const [retireAt, setRetireAt] = useState<string | null>(null);
  const retire = async (iso: string) => {
    if (!a || !iso) return;
    const day = fromIsoDate(iso);
    await patchNow({ active: false, end_type: "脱落", dropout_reason: "退社", hold_since: null, resign: day }, `退社にしました（${day}）`);
    const { values, dates } = passerSheetValues({ ...a, resign: day }, ["resign"]);
    const r = await fetch("/api/sheet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "passerSet",
        data: { name_kanji: a.name_kanji, name_kana: a.name_kana, phone: a.phone, gender: a.gender, age: a.age, source: a.source, location: a.location, apply_date: a.apply_date, values, dates },
      }),
    }).then((x) => x.json()).catch((e) => ({ error: (e as Error).message }));
    if (r.error) setError(`アプリには保存しました。合格表の退社欄に書けませんでした：${r.error}`);
  };
  const setHold = async (on: boolean, msg?: string) => {
    if (!a) return;
    await patchNow({ hold_since: on ? new Date().toISOString() : null }, msg ?? (on ? "保留にしました" : "保留を解除しました"));
    if (!a.pass_first && a.active && on !== isHold(a)) void pushFirstTT(a.id, on ? "保留" : null);
  };

  // 一次の結果：アプリに記録して、TimeTreeの一次面談の予定（タイトル冒頭・メモ）にも反映
  const firstRes = (x: Applicant): string | null =>
    x.pass_first ? "通過" : !x.active ? (/辞退/.test(x.dropout_reason ?? "") ? "辞退" : x.end_type === "不採用" ? "落ち" : null) : isHold(x) ? "保留" : null;
  // 一次の結果を応募管理のSTに書く（通過→〇・落ち→落ち・それ以外→空）。通過なら合格表にも行を作る
  async function pushFirstSheet(x: Applicant, result: string | null, reason?: string | null) {
    // 保留にしていた人を通過にしたら、一次面談日を今日にする（日報は今日の通過として数える）
    const day = result === "通過" && isHold(x) ? new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10) : undefined;
    const post = (body: object) =>
      fetch("/api/sheet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        .then((r) => r.json())
        .catch((e) => ({ error: (e as Error).message }));
    const who = { name_kanji: x.name_kanji, name_kana: x.name_kana, phone: x.phone };
    const [st, ps] = await Promise.all([
      (async () => {
        const r1 = await post({ action: "firstResult", data: { ...who, result, day, reason: result === "落ち" ? (reason ?? x.dropout_reason ?? "") : "" } });
        if (!/見つかりません/.test(r1.error ?? "")) return r1;
        // 応募管理にいない人（登録時の追記失敗など）は、行を足してからもう一度書く
        const ap = await post({
          action: "append",
          data: {
            apply_date: (x.apply_date ?? "").replace(/-/g, "/") || undefined, source: x.source, desired_job: x.job_title ?? x.desired_job, ...who, name_kana: x.name_kana,
            gender: x.gender, age: x.age, location: x.location, residence: x.residence ?? x.address, st: "",
          },
        });
        if (ap.error) return { error: `応募管理に行を足せませんでした（${ap.error}）` };
        const r2 = await post({ action: "firstResult", data: { ...who, result, day, reason: result === "落ち" ? (reason ?? x.dropout_reason ?? "") : "" } });
        return r2.error ? r2 : { ...r2, added: true };
      })(),
      result === "通過"
        ? post({
            action: "passerSet",
            data: {
              ...who, gender: x.gender, age: x.age, source: x.source, location: x.location, apply_date: x.apply_date,
              values: {}, dates: [], job: x.job_title ?? x.desired_job,
            },
          })
        : Promise.resolve(null),
    ]);
    const msg = [
      st.error ? `応募管理：${st.error}` : st.skipped ? `応募管理：STが「${st.st}」なので変えていません` : `応募管理${st.added ? "に行を足し、" : ""}${st.row}行目のSTを「${st.st || "空欄"}」に${st.day ? `・一次面談日を${st.day.slice(5).replace("-", "/")}に` : ""}`,
      ps ? (ps.error ? `合格表：${ps.error}` : `合格表${ps.row}行目${ps.added ? "に追加" : "にあり"}`) : "",
    ].filter(Boolean).join("・");
    if (st.error || ps?.error) setError(msg);
    else toast.show(msg);
  }
  async function pushFirstTT(id: string, result: string | null, reason?: string | null) {
    const r = await fetch("/api/timetree/first-result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, result, reason: reason ?? undefined }),
    }).catch(() => null);
    const j = await r?.json().catch(() => ({}));
    // 一次面談はスプシで管理するので、TimeTreeに予定がない人はなにも出さない
    if (r?.ok) toast.show(`TimeTree：${j?.title ?? "反映しました"}${j?.message ?? ""}`);
  }
  async function setFirst(r: "通過" | "保留" | "落ち" | "辞退") {
    if (!a) return;
    if (firstRes(a) === r) return;
    let patch: Partial<Applicant>;
    if (r === "通過") {
      const next = applyStep(a, 0, true);
      patch = { active: true, end_type: null, hold_since: null, stage: deriveStage(next) };
      STEPS.forEach((st) => (patch[st.key] = next[st.key]));
      ttDirty.current = true;
    } else if (r === "保留") patch = { active: true, end_type: null, hold_since: new Date().toISOString() };
    else if (r === "落ち")
      patch = { active: false, end_type: "不採用", hold_since: null, dropout_reason: /辞退/.test(a.dropout_reason ?? "") ? null : a.dropout_reason };
    else patch = { active: false, end_type: "脱落", hold_since: null, dropout_reason: "辞退" };
    if (r !== "通過" && a.pass_first) {
      const next = applyStep(a, 0, false);
      patch = { ...patch, pass_first: false, stage: deriveStage(next) };
    }
    await patchNow(patch, `一次：${r}にしました`);
    if (r === "落ち") reasonSent.current = (patch.dropout_reason ?? a.dropout_reason ?? "").trim();
    void pushFirstTT(a.id, r, patch.dropout_reason ?? a.dropout_reason);
    void pushFirstSheet(a, r);
  }
  // 落ちの理由は、書き終えて入力欄を離れたときに1回だけTimeTreeへ送る（打っている途中では送らない＝コメントが何個も付かない）
  const reasonSent = useRef<string | null>(null);
  useEffect(() => {
    if (a && reasonSent.current === null) reasonSent.current = (a.dropout_reason ?? "").trim();
  }, [a]);
  function sendReason(v: string) {
    const why = v.trim();
    if (!a || firstRes(a) !== "落ち" || !why || why === reasonSent.current) return;
    reasonSent.current = why;
    void pushFirstTT(a.id, "落ち", why);
    void pushFirstSheet(a, "落ち", why); // 応募管理の「落ち理由」にも書く
  }

  // 対象外（電話の段階で対象にならない人）
  async function outOfScope() {
    if (!a) return;
    await patchNow({ active: false, end_type: "不採用", dropout_reason: "対象外", in_call: false, next_call_at: null }, "対象外にしました");
    await logCall(a.id, "対象外");
  }
  // 状態は変えずに対応中の一覧から外す（応募管理からも外す）
  async function offCall() {
    if (!a) return;
    await patchNow({ in_call: false, next_call_at: null, archived_at: new Date().toISOString() }, "対応中から外しました");
    await logCall(a.id, "外す");
  }

  // 外れた人を対応中（と応募管理）に戻す
  async function onCall() {
    if (!a) return;
    await patchNow({ in_call: true, archived_at: null }, "対応中に戻しました");
    await logCall(a.id, "メモ", "対応中に戻しました");
  }

  async function remove() {
    if (!a || !confirm("この求職者を削除しますか？")) return;
    await supabase.from("applicants").delete().eq("id", a.id);
    router.push(home.href);
  }

  if (loading)
    return (
      <div className="space-y-3 pt-12">
        <div className="h-8 w-40 animate-pulse rounded-lg bg-fill/[0.12]" />
        <div className="card h-40 animate-pulse" />
      </div>
    );
  if (!a) return <p className="pt-12 text-[15px] text-ios-red">{error ?? "見つかりません"}</p>;

  const drop = dropoutIndex(a);
  const ng = endLabel(a) === "不採用";
  const preFirst = !a.pass_first;
  const actions: SheetAction[] = a.active && preFirst
    ? [
        { label: "対象外にする", tone: "red", onClick: () => void outOfScope() },
        ...(a.in_call && !a.archived_at
          ? [{ label: "対応中から外す", onClick: () => void offCall() }]
          : [{ label: "対応中に戻す", onClick: () => void onCall() }]),
      ]
    : a.active
    ? [
        ...(a.started ? [{ label: "退社にする（退社日を入れる）", tone: "red" as const, onClick: () => setRetireAt(new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)) }] : []),
        { label: "脱落にする", tone: "red", onClick: () => setEnd("脱落") },
        { label: "不採用にする", tone: "red", onClick: () => setEnd("不採用") },
        isHold(a)
          ? { label: "保留を解除", onClick: () => setHold(false) }
          : { label: "保留にする", tone: "orange", onClick: () => setHold(true) },
      ]
    : [
        { label: "進行中に戻す", onClick: () => setEnd(null) },
        { label: ng ? "脱落に変更" : "不採用に変更", tone: "red", onClick: () => setEnd(ng ? "脱落" : "不採用") },
      ];

  const sections = [
    ["① 一次面談ヒアリング", MAIN_FIELDS],
    ["② 二次面接ヒアリング", H2_FIELDS],
    ["③ 合格連絡ヒアリング", H3_FIELDS],
  ] as const;

  return (
    <div className="space-y-6">
      {toast.node}
      {!editable && (
        <p className="rounded-2xl bg-ios-orange/10 px-4 py-2.5 text-[14px] text-ios-orange">
          閲覧のみ：OB者が{me?.staff ?? "自分"}の人だけ編集できます{a.ob_person ? `（この人のOB者：${a.ob_person}）` : "（OB者がまだ決まっていない人は管理者が編集します）"}
        </p>
      )}
      <fieldset disabled={!editable} className="min-w-0 space-y-6">
      <div>
        <PageHeader title={a.name_kanji || "（無題）"} back={home} right={
            <span className="flex items-center gap-1.5">
              {isHold(a) && !a.pass_first && <PassSmsButton p={a as never} />}
              <SmsButton p={a as never} />
              {a.phone && (
                <a
                  href={`tel:${a.phone.replace(/[^\d+]/g, "")}`}
                  aria-label="発信"
                  className="press flex h-8 w-8 items-center justify-center rounded-full bg-ios-green text-white"
                >
                  {Icon.phone("h-4 w-4")}
                </a>
              )}
            </span>
          } />
        <div className="flex items-center gap-1.5 text-[15px] text-label2">
          <span className={`h-2 w-2 shrink-0 rounded-full ${areaDot(a.location)}`} />
          <span className="min-w-0 truncate">
            {[a.name_kana, a.location, a.age && `${a.age}歳`].filter(Boolean).join(" · ")}
          </span>
          {/* 応募日：タップで変更 */}
          <label className="relative ml-auto shrink-0 text-[13px] text-label3">
            応募日 {toIsoDate(a.apply_date).replace(/-/g, "/") || "未入力"}
            <input
              type="date"
              value={toIsoDate(a.apply_date)}
              onChange={(e) => setText("apply_date", e.target.value.replace(/-0?/g, "/"))}
              className="absolute inset-0 opacity-0"
              aria-label="応募日"
            />
          </label>
        </div>
        {/* 応募先の会社：大きく表示。長押しで変更 */}
        <span
          onPointerDown={() => editable && (press.current = setTimeout(() => setCoSheet(true), 500))}
          onPointerUp={() => clearTimeout(press.current)}
          onPointerLeave={() => clearTimeout(press.current)}
          onPointerCancel={() => clearTimeout(press.current)}
          onContextMenu={(e) => e.preventDefault()}
          className={`mt-1.5 inline-block select-none rounded-lg px-2 py-0.5 text-[22px] font-bold leading-tight [-webkit-touch-callout:none] ${
            coOf(a) === "universe" ? "bg-[#0a84ff]/12 text-[#0a6fd6]" : "bg-[#e5323b]/12 text-[#d42a33]"
          }`}
        >
          {coStaff(a.company)}
          {coOf(a)}
        </span>
      </div>

      {a.active && (
        <div className="-mt-3">
          <StartChip a={a} size="md" />
        </div>
      )}

      <GuysAlert p={a} />

      {error && <p className="rounded-2xl bg-ios-red/10 px-4 py-2.5 text-[14px] text-ios-red">{error}</p>}

      {/* 要確認（理由つき）：在籍などを確認してもらう */}
      {a.active && a.check_reason && (
        <div className="card animate-fade-up space-y-3 p-4 ring-1 ring-ios-red/30">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-ios-red">
            {Icon.warn("h-5 w-5")}要確認
          </p>
          <p className="text-[13px] text-label2">{a.check_reason}</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setEnd("脱落")} className="btn bg-ios-red/10 text-ios-red">
              脱落にする
            </button>
            <button onClick={() => patchNow({ check_reason: null }, "確認済みにしました")} className="btn bg-ios-green/15 text-ios-green">
              確認済み（続いている）
            </button>
          </div>
        </div>
      )}

      {/* 保留1ヶ月：要確認 */}
      {needsCheck({ ...a, check_reason: null }) && (
        <div className="card animate-fade-up space-y-3 p-4 ring-1 ring-ios-red/30">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-ios-red">
            {Icon.warn("h-5 w-5")}保留から{holdDays(a)}日たっています
          </p>
          <p className="text-[13px] text-label2">状況を更新してください</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setEnd("脱落")} className="btn bg-ios-red/10 text-ios-red">
              脱落
            </button>
            <button onClick={() => setEnd("不採用")} className="btn bg-fill/[0.14] text-label">
              不採用
            </button>
            <button onClick={() => setHold(true, "保留を延長しました")} className="btn bg-ios-orange/15 text-ios-orange">
              まだ保留（30日延長）
            </button>
          </div>
        </div>
      )}

      {/* 進捗・電話の記録・一次の結果 */}
      <section>
        <h2 className="section-title">進捗</h2>
        <div className="card p-4">
          <ol className="flex items-start justify-between">
            {STEPS.map((s, i) => {
              const done = a[s.key];
              const stopHere = !a.active && i === drop;
              const dim = !a.active && i > drop;
              return (
                <li key={s.key} className="relative flex flex-1 flex-col items-center">
                  {i > 0 && (
                    <span
                      className={`absolute top-[13px] h-[2px] rounded-full transition-colors duration-300 ${
                        done ? (a.active ? "bg-ios-green" : "bg-label3") : "bg-fill/25"
                      }`}
                      style={{ width: "calc(100% - 32px)", right: "calc(50% + 16px)" }}
                    />
                  )}
                  <button
                    onClick={() => toggleStep(i)}
                    aria-label={s.label}
                    className={`press relative z-[1] flex h-7 w-7 items-center justify-center rounded-full transition-all duration-300 ease-spring ${
                      done
                        ? a.active
                          ? "bg-ios-green text-white shadow-[0_2px_8px_rgb(var(--green)/0.4)]"
                          : "bg-label3 text-white"
                        : stopHere
                          ? ng
                            ? "bg-label2 text-white"
                            : "bg-ios-red text-white shadow-[0_2px_8px_rgb(var(--red)/0.4)]"
                          : "border-[1.5px] border-fill/40 bg-surface"
                    } ${dim ? "opacity-40" : ""}`}
                  >
                    {done ? Icon.check("h-4 w-4") : stopHere ? Icon.xmark("h-4 w-4") : null}
                  </button>
                  <span
                    className={`mt-1.5 text-center text-[11px] leading-tight ${
                      stopHere ? (ng ? "font-semibold text-label2" : "font-semibold text-ios-red") : done ? "text-label" : "text-label3"
                    } ${dim ? "opacity-40" : ""}`}
                  >
                    {s.label}
                  </span>
                </li>
              );
            })}
            {!a.active && drop >= STEPS.length && <li className="sr-only">スタート後に{endLabel(a)}</li>}
          </ol>

          <div className="mt-4 flex items-center gap-2 border-t border-sep/20 pt-3">
            <span className="text-[15px] text-label2">
              {!a.active
                ? dropoutIndex(a) === 0
                  ? endText(a)
                  : a.started && /退社/.test(a.dropout_reason ?? "")
                    ? `退社（${a.resign || "日付なし"}）`
                    : `${endLabel(a)}（${dropoutPhase(a)}）`
                : isHold(a)
                  ? `保留中 · ${holdDays(a)}日目`
                  : "進行中"}
            </span>
            <button onClick={() => setSheet(true)} className="btn-tinted ml-auto px-3 py-1 text-[14px]">
              状態を変更
            </button>
          </div>
          {/* 電話の記録（留守・時節・SMS返信・繋がった→一次）。対応中タブから開いたときだけ */}
          {path.startsWith("/calls/") && (
            <div className="mt-4">
              <ContactPanel a={a} onPatch={(p) => setA((x) => (x ? { ...x, ...p } : x))} onMsg={toast.show} />
            </div>
          )}
          {/* 一次の結果（TimeTreeの一次面談の予定にも反映） */}
          <div className="mt-4">
            <p className="mb-1.5 text-[12px] font-semibold text-label2">一次の結果（TimeTreeにも反映）</p>
            <div className="grid grid-cols-4 gap-2">
              {(["通過", "保留", "落ち", "辞退"] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => void setFirst(r)}
                  className={`tile press py-2.5 ${firstRes(a) === r ? "" : "tile-off"}`}
                  style={{ "--c": r === "通過" ? "var(--green)" : r === "保留" ? "var(--orange)" : "var(--red)" } as React.CSSProperties}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
          <Reschedule
            a={a}
            onMsg={toast.show}
            onDone={(patch, found) => {
              setA((p) => (p ? { ...p, ...patch } : p));
              if (!found && "second_interview_at" in patch) ttDirty.current = true; // 予定がなければ新しく入れる
            }}
          />
          {/* 二次面接がTimeTreeに未登録なら手動で入れ直せる */}
          {a.pass_first && toIsoDateTime(secondAt(a)) && (
            <button onClick={() => void syncTT(a, true)} className="btn-tinted mt-2 w-full py-2 text-[14px]">
              {(a.tt_second ?? "").split("|")[0] ? "TimeTreeの二次面接を入れ直す" : "二次面接をTimeTreeに入れる"}
            </button>
          )}
          {!a.active && (
            <ImeInput
              value={a.dropout_reason ?? ""}
              onValue={(v) => setText("dropout_reason", v)}
              onBlur={(e) => sendReason(e.currentTarget.value)}
              placeholder={`${endLabel(a)}理由`}
              className="field mt-2"
            />
          )}
        </div>
      </section>

      <NotesImport
        a={a}
        variant="row"
        onSaved={(next, keys) => {
          if (keys.includes("second_interview_at") || keys.includes("pass_first")) ttDirty.current = true;
          setA(next);
          toast.show(`${keys.filter((k) => k !== "stage").length}件を記録しました`);
        }}
      />

      {/* ヒアリング */}
      {sections.map(([title, fields], i) => (
        <Collapsible key={title} title={title} open={!!open[i]} onToggle={() => setOpen((o) => ({ ...o, [i]: !o[i] }))}>
          <FieldList
            compact
            fields={fields}
            get={(k) => (k === "second_interview_at" ? secondAt(a) : getField(a, k))}
            set={setText}
            extra={{
              second_interview_at: (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    ttDirty.current = true;
                    setText("meet_type", isZoom(a) ? "対面" : "zoom");
                  }}
                  className={`rounded-full px-2 py-0.5 text-[12px] font-bold ${isZoom(a) ? "bg-accent text-white" : "bg-fill/[0.12] text-label2"}`}
                >
                  Zoom
                </button>
              ),
            }}
          />
        </Collapsible>
      ))}

      {a.pass_first && (
        <Collapsible title="④ 合格後（合格者スプシ連動）" open={!!open[3]} onToggle={() => setOpen((o) => ({ ...o, 3: !o[3] }))}>
          <FieldList
            compact
            fields={PASSER_FIELDS}
            get={(k) =>
              getField(a, k) ??
              (k === "h2_days" ? a.days_per_week : k === "h2_location" ? a.location_pref : k === "start_date" ? a.start_available : null)
            }
            set={setText}
          />
        </Collapsible>
      )}

      {(a.started || /退社/.test(a.dropout_reason ?? "")) && <StaffCard a={a} patch={patchNow} onError={setError} />}

      {a.pass_first && <CallHistory id={a.id} />}

      <BlacklistButton a={a as never} onDone={(m) => toast.show(m)} />

      <div className="card">
        <button onClick={remove} className="flex w-full items-center justify-center gap-2 py-3 text-[17px] text-ios-red hl">
          {Icon.trash("h-5 w-5")}この求職者を削除
        </button>
      </div>

      <Sheet open={sheet} title="状態を変更" actions={actions} onClose={() => setSheet(false)} />
      {retireAt !== null && (
        <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <button aria-label="閉じる" onClick={() => setRetireAt(null)} className="absolute inset-0 bg-black/30" />
          <div className="glass relative w-full max-w-md space-y-3 rounded-2.5xl p-4">
            <p className="text-[17px] font-semibold">退社日</p>
            <input type="date" value={retireAt} onChange={(e) => setRetireAt(e.target.value)} className="w-full rounded-lg bg-fill/[0.12] px-3 py-2 text-[16px]" />
            <button
              disabled={!retireAt}
              onClick={() => {
                const d = retireAt;
                setRetireAt(null);
                void retire(d);
              }}
              className="btn w-full bg-ios-red py-2.5 text-white disabled:opacity-50"
            >
              退社にする
            </button>
          </div>
        </div>
      )}

      <Sheet
        open={coSheet}
        title="応募先の会社"
        actions={[
          ...COMPANIES.map((co) => ({ label: co, onClick: () => setText("company", coStaff(a.company) + co) })),
          {
            label: coStaff(a.company) ? "担当者名を変える" : "担当者名を入れる（個人の求人）",
            onClick: () => {
              const n = window.prompt("求人を出した担当者の名前（例：丸山）", coStaff(a.company))?.trim();
              if (n != null) setText("company", n.replace(/antrace|universe/gi, "") + coOf(a));
            },
          },
          ...(coStaff(a.company) ? [{ label: "担当者名を外す", tone: "red" as const, onClick: () => setText("company", coOf(a)) }] : []),
        ]}
        onClose={() => setCoSheet(false)}
      />
      </fieldset>
    </div>
  );
}
