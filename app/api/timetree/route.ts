import { syncSheets } from "@/lib/sheet-sync";
import { ttLogin, ttCalendarId, ttEvents, ttRoleLabels, type TTEvent } from "@/lib/timetree";
import { supabase as sb, normName, normKana, applyStep, deriveStage, STEPS, secondAt, toIsoDateTime, type Applicant, type StepKey } from "@/lib/supabase";
import { callGas } from "@/lib/gas";

export const runtime = "nodejs";
export const maxDuration = 60;

type Row = Pick<Applicant, "id" | "name_kanji" | "name_kana" | "age" | "active" | "start" | "visit_at" | "second_interview_at" | "start_available" | "first_at" | "apply_date" | StepKey>;

const WD = ["日", "月", "火", "水", "木", "金", "土"];
const ms = (e: TTEvent) => (e.start_at < 1e12 ? e.start_at * 1000 : e.start_at);
// 日本時間の日付（YYYY-MM-DD）
const jstDay = (t: number) => new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);
function fmt(e: TTEvent, withTime = true) {
  const d = new Date(ms(e) + 9 * 3600 * 1000); // JST
  const s = `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WD[d.getUTCDay()]})`;
  return e.all_day || !withTime ? s : `${s} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

// 件名から予定の種類を判定
//  「スタート」→ スタート予定日 / 「電話」→ 一次面談（通過なら一次通過）/ 🔥 → 来社（二次面接）
function kind(title: string, note = "", label?: number, roles?: { first: number | null; tokyo: number | null; osaka: number | null }): "start" | "phone" | "visit" | null {
  if (/スタート/.test(title)) return "start";
  // 色で判定：グレー＝一次、黄色・紫＝二次
  if (roles?.first != null && label === roles.first) return "phone";
  if (label != null && (label === roles?.tokyo || label === roles?.osaka)) return "visit";
  if (/電話/.test(title)) return "phone";
  if (/🔥|来社|二次/.test(title)) return "visit";
  if (/電話番号/.test(note)) return "phone"; // 件名に「電話」がない一次面談（メモに電話番号がある）
  return null;
}

// 毎朝の自動実行（Vercel Cron）は GET で来る
export const GET = POST;

export async function POST() {
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR) {
    return Response.json({ error: "TIMETREE_EMAIL / TIMETREE_PASSWORD / TIMETREE_CALENDAR が未設定です" }, { status: 500 });
  }
  try {
    const session = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
    const calId = await ttCalendarId(session, TIMETREE_CALENDAR);
    const [all, roles] = await Promise.all([ttEvents(session, calId), ttRoleLabels(session, calId).catch(() => undefined)]);

    const now = Date.now();
    const events = all
      .filter((e) => ms(e) > now - 60 * 864e5 && ms(e) < now + 90 * 864e5)
      .sort((a, b) => ms(a) - ms(b)); // 古い順に処理し、新しい予定で上書き

    // 読み書きはサーバーの鍵で（ログイン必須の設定にしたため、公開鍵だと0人に見える）
    const people: Row[] = [];
    const cols = ["id", "name_kanji", "name_kana", "age", "active", "start", "visit_at", "second_interview_at", "start_available", "first_at", "apply_date", ...STEPS.map((s) => s.key)];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("applicants").select(cols.join(",")).range(from, from + 999);
      if (error) throw new Error(error.message);
      people.push(...((data ?? []) as unknown as Row[]));
      if (!data || data.length < 1000) break;
    }

    // 名前（漢字・カナ）→ 人 の索引。3文字以上のみ（担当者名などの誤一致を防ぐ）
    const index = new Map<string, Row[]>();
    const add = (k: string, p: Row) => {
      if (k.length < 3) return;
      const list = index.get(k) ?? [];
      if (!list.includes(p)) index.set(k, [...list, p]);
    };
    for (const p of people) {
      add(normName(p.name_kanji), p);
      add(normKana(p.name_kana), p);
    }
    const keys = [...index.keys()].sort((a, b) => b.length - a.length);

    const changes = new Map<string, { p: Row; patch: Partial<Applicant>; notes: string[]; startAt?: number; obAt?: number }>();
    const unmatched: string[] = [];
    const ambiguous: string[] = [];

    for (const e of events) {
      const title = e.title ?? "";
      const k = kind(title, e.note ?? "", e.label_id != null ? Number(e.label_id) : undefined, roles);
      if (!k) continue; // 担当者のシフト等は無視
      const text = normKana(`${title} ${e.note ?? ""}`);
      const key = keys.find((n) => text.includes(n));
      if (!key) {
        unmatched.push(`${fmt(e)} ${title}`);
        continue;
      }
      let rows = index.get(key)!;
      if (rows.length > 1) {
        const age = /[(（](\d{2})[)）]/.exec(title)?.[1];
        const byAge = age ? rows.filter((r) => r.age === age) : [];
        if (byAge.length === 1) rows = byAge;
        else {
          ambiguous.push(`${fmt(e)} ${title}（同名${rows.length}人）`);
          continue;
        }
      }
      const p = rows[0];
      const c = changes.get(p.id) ?? { p, patch: {}, notes: [] };
      const cur = { ...p, ...c.patch } as Row;
      const past = ms(e) <= now;

      if (k === "start") {
        c.patch.start_available = fmt(e, false);
        c.startAt = ms(e); // 新しい予定で上書き
        c.notes.push(`スタート予定日 ${fmt(e, false)}`);
      } else if (k === "phone") {
        // 一次面談の日時（アプリに入っていない人だけ。リスケは新しい予定で上書き）
        // （仮）はとりあえず置いているだけで、一次の予定ではない。前にそこから入れた日時は消す
        if (/[(（]仮[)）]/.test(title)) {
          if (p.first_at === new Date(ms(e)).toISOString() && c.patch.first_at === undefined) {
            c.patch.first_at = null;
            c.notes.push("（仮）の一次日時を消しました");
          }
        } else if (!p.first_at && !/リスケ|キャンセル/.test(title)) {
          c.patch.first_at = new Date(ms(e)).toISOString();
          c.notes.push(`一次面談 ${fmt(e)}`);
        }
        if (/通過/.test(title) && !cur.pass_first) {
          Object.assign(c.patch, pick(applyStep(cur, 0, true)));
          c.notes.push("一次通過✓");
        }
      } else if (k === "visit") {
        // 年も入れる。年の書き方が違うだけ（同じ日時）なら書き換えない
        const at = `${jstDay(ms(e)).slice(0, 4)}/${fmt(e)}`;
        const same = toIsoDateTime(secondAt(p)) === toIsoDateTime(at);
        c.patch.second_interview_at = same ? p.second_interview_at : at;
        c.patch.visit_at = same && p.visit_at ? p.visit_at : at;
        c.obAt = ms(e); // 合格表の「二次面接日」にも書く（新しい予定で上書き）
        c.notes.push(`二次面接 ${fmt(e)}`);
        const notCame = /来ず|リスケ|仮|辞退|キャンセル/.test(title);
        if (past && !notCame && !cur.visited) {
          Object.assign(c.patch, pick(applyStep({ ...cur, ...c.patch } as Row, 1, true)));
          c.notes.push("来社✓");
        }
        if (/(^|[^ン])クローズ/.test(title) && !/アンクロ/.test(title) && !cur.hired) {
          Object.assign(c.patch, pick(applyStep({ ...cur, ...c.patch } as Row, 2, true)));
          c.notes.push("採用✓");
        }
      }
      changes.set(p.id, c);
    }

    // スタート予定日になったら「スタート」にする（進行中の人だけ）
    const today = jstDay(now);
    const passers: { kanji: string; kana: string | null; start?: string; started?: boolean; ob?: string }[] = [];
    const ymdSlash = (t: number) => jstDay(t).replace(/-/g, "/");
    for (const c of changes.values()) {
      const ob = c.obAt != null ? ymdSlash(c.obAt) : undefined;
      if (c.startAt == null || c.p.active === false || (c.p.start && !/スタート/.test(c.p.start))) {
        // 辞退などはスタートは触らない（二次面接日だけ書く）
        if (ob) passers.push({ kanji: c.p.name_kanji, kana: c.p.name_kana, ob });
        continue;
      }
      const started = jstDay(c.startAt) <= today;
      const cur = { ...c.p, ...c.patch } as Row;
      if (started && !cur.started) {
        Object.assign(c.patch, pick(applyStep(cur, STEPS.length - 1, true)));
        c.notes.push("スタート✓");
      }
      if (started && !cur.start) c.patch.start = "スタート";
      passers.push({ kanji: c.p.name_kanji, kana: c.p.name_kana, start: ymdSlash(c.startAt), started, ob });
    }

    const updated: { name: string; notes: string }[] = [];
    for (const { p, patch, notes } of changes.values()) {
      const merged = { ...p, ...patch } as Row;
      const diff = Object.fromEntries(Object.entries(patch).filter(([k, v]) => p[k as keyof Row] !== v));
      if (!Object.keys(diff).length) continue;
      if (STEPS.some((s) => s.key in diff)) diff.stage = deriveStage(merged);
      const { error } = await sb.from("applicants").update(diff).eq("id", p.id);
      if (error) throw new Error(error.message);
      updated.push({ name: p.name_kanji, notes: [...new Set(notes)].join(" / ") });
    }
    // 合格者スプシにもスタート予定日・スタート・二次面接日を書く（対応拠点は応募管理の「面接」に合わせる。毎回）
    let sheet: Record<string, unknown> = {};
    try {
      sheet = (await callGas({ action: "passer", items: passers })).json;
    } catch (e) {
      sheet = { error: (e as Error).message };
    }
    // 応募管理スプシ・合格表の結果をアプリに反映（毎朝）
    let fromSheets: unknown;
    try {
      fromSheets = (await syncSheets(true)).changed.length;
    } catch (e) {
      fromSheets = { error: (e as Error).message };
    }
    return Response.json({ total: events.length, people: people.length, updated, unmatched: unmatched.slice(0, 50), ambiguous, sheet, fromSheets });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

function pick(a: Pick<Applicant, StepKey>) {
  return Object.fromEntries(STEPS.map((s) => [s.key, a[s.key]])) as Pick<Applicant, StepKey>;
}
