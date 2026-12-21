// 日報・月報：TimeTreeの「電話」予定（一次面談）を読む。件名の頭に結果が書いてある
//   例「通過：カワシモコウキ(27)電話」「落ち：Antrace クスノキヨウコ(36) 電話」「入室なし:…」「リスケ：…」
//   グレーの予定が一次面談。（仮）はとりあえず置いているだけなので一次の予定として扱わない
import { ttLogin, ttCalendarId, ttEvents, ttRoleLabels, type TTEvent } from "@/lib/timetree";
import { normKana, normName } from "@/lib/supabase";
import { parseDay, type TTFirst, type TTOb, type TTStart } from "@/lib/report";

const JST = 9 * 3600e3;
const ms = (e: TTEvent) => (e.start_at < 1e12 ? e.start_at * 1000 : e.start_at);

export function firstResultOf(title: string): string | null {
  if (/留守/.test(title)) return "集計対象外"; // 留守＝まだ電話がつながっていない（一次面談に数えない）
  if (/リスケ/.test(title)) return "リスケ";
  if (/通過/.test(title)) return "通過";
  if (/入室なし|入室無し/.test(title)) return "入室なし";
  if (/不通|繋がらず|つながらず|返信な[しい]|返信無し/.test(title)) return "電話不通";
  if (/辞退|キャンセル/.test(title)) return "辞退";
  if (/落ち|不合格|見送り/.test(title)) return "落ち";
  if (/保留|検討|未決/.test(title)) return "未決";
  return null;
}

// 二次面談（OB）の件名の結果
export function obResultOf(title: string): string | null {
  if (/アンクロ/.test(title)) return "アンクロ";
  if (/(^|[^ン])クローズ/.test(title)) return "クローズ";
  if (/リスケ/.test(title)) return "リスケ";
  if (/来ず|来社なし|来社無し|飛び/.test(title)) return "来社なし";
  if (/辞退|キャンセル|返信待ち|返信な[しい]|返信無し/.test(title)) return "辞退";
  if (/検討/.test(title)) return "検討";
  if (/ステイ|保留|未決/.test(title)) return "未決";
  return null;
}

type P = { id: string; name_kanji: string; name_kana: string | null; age: string | null; apply_date?: string | null; created_at?: string };

// 件名・メモから名前で応募者を探す（3文字以上。同名は年齢で絞る）
function matcher(people: P[]) {
  const index = new Map<string, P[]>();
  const add = (k: string, p: P) => k.length >= 3 && index.set(k, [...new Set([...(index.get(k) ?? []), p])]);
  for (const p of people) {
    add(normName(p.name_kanji), p);
    add(normKana(p.name_kana), p);
  }
  const keys = [...index.keys()].sort((a, b) => b.length - a.length);
  return (e: TTEvent) => {
    const title = e.title ?? "";
    const text = normKana(`${title} ${e.note ?? ""}`);
    const key = keys.find((n) => text.includes(n));
    let rows = key ? index.get(key)! : [];
    if (rows.length > 1) {
      const age = /[(（](\d{2})[)）]/.exec(title.normalize("NFKC"))?.[1];
      const same = age ? rows.filter((r) => (r.age ?? "").normalize("NFKC").trim() === age) : [];
      if (same.length) rows = same;
      // 同じ人が何度も応募しているときは、予定の日より前でいちばん新しい応募
      if (rows.length > 1) {
        const at = ms(e);
        const day = (r: P) => +new Date(parseDay(r.apply_date, new Date(at + JST).toISOString().slice(0, 10)) ?? (r.created_at ?? "").slice(0, 10));
        const before = rows.filter((r) => day(r) <= at).sort((a, b) => day(b) - day(a));
        rows = before.length ? [before[0]] : [];
      }
    }
    const p = rows.length === 1 ? rows[0] : null;
    const label = (/名前[：:]\s*([^\s　]+(?:[\s　][^\s　]+)?)\s*年齢/.exec(e.note ?? "")?.[1] ?? title.replace(/^[^：:]*[：:]/, "").replace(/電話.*$/, "")).replace(/🔥/g, "").replace(/^[^ァ-ヶ]*?(Antrace|Universe)/i, "").replace(/^(Antrace|Universe|庄司|丸山由理|\s)+/gi, "").trim();
    return { p, label };
  };
}

type Fetched = { all: TTEvent[]; roles: { first: number | null; tokyo: number | null; osaka: number | null } };
// TimeTreeから予定と色を取ってくる（名前の照合とは別にして、DBの読み込みと並行で動かせるようにする）
// 同じサーバーで2分以内なら前回の取得結果を使う（再集計や回答保存のたびにTimeTreeへ行かない）
let ttCache: { at: number; v: Promise<Fetched> } | null = null;
export function fetchTtFirsts(): Promise<Fetched> {
  if (ttCache && Date.now() - ttCache.at < 120e3) return ttCache.v;
  const v = fetchTtFirstsNow();
  ttCache = { at: Date.now(), v };
  v.catch(() => (ttCache = null));
  return v;
}
async function fetchTtFirstsNow(): Promise<Fetched> {
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR) throw new Error("TimeTreeの設定がありません");
  const session = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
  const calId = await ttCalendarId(session, TIMETREE_CALENDAR);
  const [all, roles] = await Promise.all([ttEvents(session, calId), ttRoleLabels(session, calId).catch(() => ({ first: null, tokyo: null, osaka: null }))]);
  return { all, roles };
}

export async function loadTtFirsts(people: P[], fromDay: string, fetched?: Fetched): Promise<TTFirst[]> {
  const { all, roles } = fetched ?? (await fetchTtFirsts());
  const from = new Date(`${fromDay}T00:00:00+09:00`).getTime();

  const match = matcher(people);
  const out: TTFirst[] = [];
  for (const e of all) {
    const title = e.title ?? "";
    // 一次面談の予定＝グレーの予定（黄色＝東京二次・紫＝大阪二次）。（仮）は電話もつながっていない仮置きなので数えない
    const isFirst = roles.first != null ? Number(e.label_id) === roles.first : /電話/.test(title) && !/🔥|来社|二次/.test(title);
    if (!isFirst || /スタート/.test(title) || /[(（]仮[)）]/.test(title)) continue;
    const t = ms(e);
    if (t < from) continue;
    const j = new Date(t + JST).toISOString();
    const { p, label } = match(e);
    out.push({ id: p?.id ?? null, name: p?.name_kanji ?? label, day: j.slice(0, 10), time: j.slice(11, 16), at: t, res: firstResultOf(title), title });
  }
  return out.sort((a, b) => a.at - b.at);
}

// TimeTreeの二次面談（OB）＝東京は黄色・大阪は紫の予定。（仮）・スタート・電話は除く
export async function loadTtObs(people: P[], fromDay: string, fetched?: Fetched): Promise<TTOb[]> {
  const { all, roles } = fetched ?? (await fetchTtFirsts());
  if (roles.tokyo == null && roles.osaka == null) throw new Error("TimeTreeの二次面談の色（黄・紫）が見つかりません");
  const from = new Date(`${fromDay}T00:00:00+09:00`).getTime();
  const match = matcher(people);
  const out: TTOb[] = [];
  for (const e of all) {
    const title = e.title ?? "";
    const lab = Number(e.label_id);
    if (lab !== roles.tokyo && lab !== roles.osaka) continue;
    if (/スタート|電話/.test(title) || /[(（]仮[)）]/.test(title)) continue;
    const t = ms(e);
    const c = e.created_at == null ? NaN : typeof e.created_at === "number" ? (e.created_at < 1e12 ? e.created_at * 1000 : e.created_at) : +new Date(e.created_at);
    if (t < from && !(c >= from)) continue;
    const j = new Date(t + JST).toISOString();
    const { p, label } = match(e);
    out.push({
      id: p?.id ?? null, name: p?.name_kanji ?? label, day: j.slice(0, 10), time: j.slice(11, 16), at: t,
      res: obResultOf(title), area: lab === roles.tokyo ? "東京" : "大阪", title,
      created: isNaN(c) ? null : new Date(c + JST).toISOString().slice(0, 10),
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

// TimeTreeの「スタート」の予定（辞退・落ち・（仮）は除く）
export async function loadTtStarts(people: P[], fromDay: string, fetched?: Fetched): Promise<TTStart[]> {
  const { all } = fetched ?? (await fetchTtFirsts());
  const from = new Date(`${fromDay}T00:00:00+09:00`).getTime();
  const match = matcher(people);
  const out: TTStart[] = [];
  for (const e of all) {
    const title = e.title ?? "";
    if (!/スタート/.test(title) || /辞退|落ち|来ず|キャンセル|飛び|[(（]仮[)）]/.test(title)) continue;
    const t = ms(e);
    if (t < from) continue;
    const j = new Date(t + JST).toISOString();
    const { p, label } = match(e);
    out.push({ id: p?.id ?? null, name: p?.name_kanji ?? label.replace(/スタート[：:]?/g, "").trim(), day: j.slice(0, 10), title });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}
