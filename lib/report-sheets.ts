// 日報・月報：応募管理スプシ（Antrace）と合格者スプシを読み、アプリのデータに重ねる
// 優先順：TimeTree ＞ 合格者スプシ ＞ 応募管理スプシ ＞ アプリ（TimeTreeは report.ts 側で上書き）
import { callGas } from "@/lib/gas";
import { normKana, normName, normPhone } from "@/lib/supabase";
import { parseDay, type ReportRow } from "@/lib/report";

export type Sheets = { apply: string[][]; passer: string[][] };
// 応募管理スプシの1行＝応募1件（日報の応募数・有効応募数はこれで数える）
export type SheetApply = { id: string; name: string; day: string; source: string | null; age: string | null; area: string | null; out: boolean };

let cache: { at: number; from: string; v: Promise<Sheets> } | null = null;
export function fetchSheets(from: string): Promise<Sheets> {
  if (cache && cache.from === from && Date.now() - cache.at < 120e3) return cache.v;
  const v = callGas({ action: "reportSheets", from }, from < "2026" ? 200000 : 45000).then(({ json }) => {
    if (json.error) throw new Error(String(json.error));
    if (!Array.isArray(json.apply) || !Array.isArray(json.passer)) throw new Error("Apps Scriptが古いです（reportSheets がありません）");
    return json as unknown as Sheets;
  });
  cache = { at: Date.now(), from, v };
  v.catch(() => (cache = null));
  return v;
}

const set = (v: string | undefined) => ((v ?? "").trim() ? (v ?? "").trim() : null);

export function mergeSheets(rows: ReportRow[], sh: Sheets, today: string): { rows: ReportRow[]; added: string[]; matched: number; applies: SheetApply[] } {
  const out = rows.map((r) => ({ ...r }));
  const by = { phone: new Map<string, ReportRow[]>(), kana: new Map<string, ReportRow[]>(), kanji: new Map<string, ReportRow[]>() };
  const put = (m: Map<string, ReportRow[]>, k: string, r: ReportRow) => k.length >= 2 && m.set(k, [...(m.get(k) ?? []), r]);
  const index = (r: ReportRow) => {
    put(by.phone, normPhone(r.phone), r);
    put(by.kana, normKana(r.name_kana), r);
    put(by.kanji, normName(r.name_kanji), r);
  };
  out.forEach(index);
  const ref = (r: ReportRow) => parseDay(r.apply_date, today) ?? r.created_at.slice(0, 10);
  const dayOf = (v: string) => {
    const d = parseDay(v, today);
    if (!d) return null;
    // 年のない日付で未来になったら去年
    return d > today ? `${+d.slice(0, 4) - 1}${d.slice(4)}` : d;
  };
  const find = (date: string | null, phone: string, kana: string, kanji: string, age: string) => {
    for (const [m, k] of [[by.phone, normPhone(phone)], [by.kana, normKana(kana)], [by.kanji, normName(kanji)]] as const) {
      if (k.length < (m === by.phone ? 10 : 2)) continue;
      let hit = m.get(k) ?? [];
      if (hit.length > 1 && age) {
        const same = hit.filter((r) => (r.age ?? "").normalize("NFKC").trim() === age.normalize("NFKC").trim());
        if (same.length) hit = same;
      }
      if (!hit.length) continue;
      // 同じ人が何度も応募しているときは、応募日がいちばん近い行
      if (hit.length > 1 && date) hit = [...hit].sort((a, b) => Math.abs(+new Date(ref(a)) - +new Date(date)) - Math.abs(+new Date(ref(b)) - +new Date(date)));
      return hit[0];
    }
    return null;
  };
  const added: string[] = [];
  const applies: SheetApply[] = [];
  let matched = 0;
  const blank = (id: string, date: string, kanji: string, kana: string): ReportRow => {
    const r: ReportRow = {
      id, name_kanji: kanji || kana, name_kana: kana || null, gender: null, age: null, phone: null, source: null, company: "Antrace", location: null,
      apply_date: date, created_at: `${date}T00:00:00+09:00`, updated_at: `${date}T00:00:00+09:00`, first_at: null, pass_first: false, visited: false,
      hired: false, started: false, active: true, end_type: null, dropout_reason: null, hold_since: null, second_interview_at: null, ob_visit: null,
      ob_result: null, close_result: null, meet_type: null, start_date: null, start_available: null, sheet: true,
    };
    out.push(r);
    index(r);
    added.push(`${kanji || kana}（${date}）`);
    return r;
  };

  // 応募管理スプシ：応募日・媒体・性別・年齢・面接地域・ST（〇＝一次通過／落ち／対象外）
  sh.apply.forEach(([date, source, kanji, kana, gender, age, phone, st, area, first], i) => {
    const d = dayOf(date);
    let r = find(d, phone, kana, kanji, age);
    if (r) matched++;
    else if (d) r = blank(`sheet:a${i}`, d, kanji, kana);
    else return;
    if (d) r.apply_date = d;
    r.source = set(source) ?? r.source;
    r.gender = set(gender) ?? r.gender;
    r.age = set(age) ?? r.age;
    r.location = set(area) ?? r.location;
    const s = (st ?? "").normalize("NFKC").trim();
    const out = /対象外|ブラックリスト|入社済/.test(s);
    // 一次面談：応募管理の「一次面談日」（空なら応募日）とSTの結果
    r.apply_first_day = (first ? dayOf(first) : null) ?? d ?? r.apply_first_day ?? null;
    r.apply_st_res = /^[〇○o0]$/i.test(s) ? "通過" : /落ち/.test(s) ? "落ち" : out ? "集計対象外" : null;
    if (/^[〇○o0]$/i.test(s)) {
      r.sheet_first = "通過";
      r.apply_pass = true;
    } else if (/落ち/.test(s)) r.sheet_first = "落ち";
    else if (out) {
      r.sheet_first = "集計対象外";
      r.dropout_reason = "対象外";
    }
    r.in_apply = true;
    if (d) applies.push({ id: r.id, name: (kanji || kana || "").trim() || "（名前なし）", day: d, source: set(source), age: set(age), area: set(area), out });
  });

  // 合格者スプシ：載っている人＝一次通過（OB設置）。OBの来社・結果
  sh.passer.forEach(([date, kanji, kana, gender, age, source, base, done, meet, obRes, closeRes, startDay, phase, obDay], i, row) => {
    const d = dayOf(date);
    let r = find(d, "", kana, kanji, age);
    if (r) matched++;
    else if (d) r = blank(`sheet:p${i}`, d, kanji, kana);
    else return;
    if (d) r.apply_date = d;
    r.source = set(source) ?? r.source;
    r.gender = set(gender) ?? r.gender;
    r.age = set(age) ?? r.age;
    if (/東京|大阪/.test(base ?? "")) r.location = /東京/.test(base) ? "東京" : "大阪";
    r.passer = true;
    r.passer_raw = row[i];
    r.pass_first = true;
    r.sheet_first = "通過";
    const v = (done ?? "").trim();
    r.ob_visit = /実施前辞退|辞退/.test(v) ? "辞退" : /未実施/.test(v) ? "来社なし" : /リスケ/.test(v) ? "リスケ" : /実施/.test(v) ? "来社" : r.ob_visit;
    if (set(obRes)) r.ob_result = set(obRes);
    if (set(closeRes)) {
      r.close_result = set(closeRes);
      r.hired = /クローズ/.test(closeRes) && !/アンクロ/.test(closeRes);
    }
    r.meet_type = set(meet) ?? r.meet_type;
    // 二次面接日（OB結果を数える日）・スタート（フェーズが「スタート」）
    if (set(obDay)) r.second_interview_at = set(obDay);
    if (/スタート/.test(phase ?? "")) r.started = true;
    if (set(startDay)) r.start_date = set(startDay);
  });
  return { rows: out, added, matched, applies };
}
