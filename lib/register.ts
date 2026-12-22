// 応募者の登録（サーバー側）：重複チェック→アプリ・スプシのうち「まだ無い方」にだけ登録（一次面談はスプシの一次面談日で管理。TimeTreeには入れない）
// 画面を閉じても最後まで進むよう、API側で全部やる
import { supabase, normKana, normPhone, todayYmd, toYmd, type EntryData } from "@/lib/supabase";
import { blocksEntry, findInApp, type Hit } from "@/lib/dup";
import { callGas } from "@/lib/gas";
import { finishMemos, loadGuys, matchGuys } from "@/lib/guys";

export type RegisterResult = { done: string; tt?: string; ttFailed?: boolean; hits?: Hit[]; sheetErr?: string | null; error?: string };

async function sheetCheck(f: EntryData): Promise<{ hits: Hit[]; err: string | null }> {
  try {
    const { json: j } = await callGas({ action: "check", data: f });
    if (j.error) return { hits: [], err: String(j.detail ? `${j.error} / ${j.detail}` : j.error) };
    return { hits: ((j.hits as Hit[]) ?? []).map((h) => ({ ...h, where: "応募管理スプシ" as const })), err: null };
  } catch {
    return { hits: [], err: "スプシに接続できませんでした" };
  }
}

// exclude：対象外の理由（あればアプリは不採用・スプシのSTは対象外・TimeTreeなし）
export async function registerEntry(
  f: EntryData,
  start: number,
  known?: { hits: Hit[]; sheetErr: string | null },
  exclude?: string | null
): Promise<RegisterResult> {
  f = { ...f, apply_date: toYmd(f.apply_date) || todayYmd() }; // 応募日は年月日。空なら保存した日
  const who = f.name_kanji || f.name_kana || "";
  // 画面で確認済みならその結果を使う（スプシの確認は遅いので）
  let hits: Hit[], sheetErr: string | null;
  if (known) ({ hits, sheetErr } = known);
  else {
    const [app, sheet] = await Promise.all([findInApp(f), sheetCheck(f)]);
    hits = [...sheet.hits, ...app].sort((a, b) => b.matches.length - a.matches.length);
    sheetErr = sheet.err;
  }
  // 一次通過済みの人だけ登録しない。それ以外は過去に応募があってもアプリ・スプシに新しく登録
  if (hits.some(blocksEntry)) return { done: `${who} は一次通過済みのため登録しませんでした`, hits, sheetErr };
  // ガイズマスタ（VS入社済み）・ブラックリストの人は対象外。スプシのSTに書き、行を青／紫にする
  const g0 = (await loadGuys().then((d) => matchGuys(f, d)).catch(() => []))[0];
  const guy = g0 ? (await finishMemos([g0]).catch(() => [g0]))[0] : undefined;
  if (guy) exclude = exclude ?? guy.kind;
  const ng = exclude ? { active: false, end_type: "不採用", dropout_reason: `対象外（${exclude}）` } : { active: true, in_call: true }; // 対応中タブへ

  const payload = Object.fromEntries(
    Object.entries(f).map(([k, v]) => [k, k === "phone" ? normPhone(v) || null : k === "name_kana" ? normKana(v) || null : v?.trim() || null])
  );
  if (guy) payload.memo = [payload.memo, guy.memo].filter(Boolean).join("\n"); // アプリのメモにも残す
  const { error } = await supabase.from("applicants").insert({ ...payload, stage: "応募", ...ng, sources: "応募管理アプリ" });
  if (error) return { done: "", error: error.message, hits, sheetErr };
  const again = hits.some((h) => h.matches.includes("電話") || h.matches.length >= 2);
  const appNote = exclude ? `対象外（${exclude}）でアプリに不採用登録` : again ? "過去の応募あり・アプリに新しく登録しました" : "アプリに登録しました";

  const sheetJob = (async () => {
    if (sheetErr) return `・スプシ未確認のため追記していません（${sheetErr}）`;
    try {
      const { json: j } = await callGas({
        action: "append",
        // スプシのメモ欄には書かない（メモになる項目は送らない）。ガイズ・ブラックリストの要約だけは書く
        data: {
          ...f,
          phone: normPhone(f.phone),
          name_kana: normKana(f.name_kana),
          memo: guy?.memo ?? "", // ガイズ・ブラックリストの要約だけメモ欄に書く
          days_per_week: "",
          job: "",
          other_applications: "",
          start_available: "",
          visit_at: "",
          impression: "",
          // STはガイズ・ブラックリストならその旨、ほかの対象外は「対象外」
          st: guy ? (guy.kind === "VS入社済み" ? "過去V入社済み" : "ブラックリスト") : exclude ? "対象外" : "",
        },
      });
      return j.error ? `・スプシ追記失敗: ${j.error}` : `・スプシ${j.row}行目に追記`;
    } catch {
      return "・スプシ追記失敗";
    }
  })();
  const sheetNote = await sheetJob;
  return { done: `${who}：${appNote}${sheetNote}`, hits, sheetErr };
}
