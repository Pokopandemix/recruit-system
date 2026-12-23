// デモ版（NEXT_PUBLIC_DEMO=1）：Supabase・スプシ・TimeTreeにはつながず、ブラウザの中だけで動く
// データは端末のlocalStorageに保存。架空の応募者で始まり、「デモをリセット」で初期状態に戻せる
/* eslint-disable @typescript-eslint/no-explicit-any */
// Supabaseの設定がない環境（デモ用のVercelプロジェクト）も自動でデモになる
export const DEMO = process.env.NEXT_PUBLIC_DEMO === "1" || !process.env.NEXT_PUBLIC_SUPABASE_URL;

type Row = Record<string, any>;
const KEY = "demo-db-v1";
const WD = "日月火水木金土";

// ===== 架空の応募者 =====
const LAST = ["佐藤", "鈴木", "高橋", "田中", "伊藤", "渡辺", "山本", "中村", "小林", "加藤", "吉田", "山田", "佐々木", "松本", "井上", "木村", "林", "清水", "山崎", "森", "池田", "橋本", "阿部", "石川"];
const LAST_K = ["サトウ", "スズキ", "タカハシ", "タナカ", "イトウ", "ワタナベ", "ヤマモト", "ナカムラ", "コバヤシ", "カトウ", "ヨシダ", "ヤマダ", "ササキ", "マツモト", "イノウエ", "キムラ", "ハヤシ", "シミズ", "ヤマザキ", "モリ", "イケダ", "ハシモト", "アベ", "イシカワ"];
const FIRST = ["翔太", "美咲", "大輝", "さくら", "健太", "葵", "蓮", "陽菜", "拓海", "結衣", "悠斗", "七海", "颯", "彩花", "湊", "凛", "樹", "楓", "陸", "芽依", "海斗", "莉子", "大和", "結菜"];
const FIRST_K = ["ショウタ", "ミサキ", "ダイキ", "サクラ", "ケンタ", "アオイ", "レン", "ヒナ", "タクミ", "ユイ", "ユウト", "ナナミ", "ハヤテ", "アヤカ", "ミナト", "リン", "イツキ", "カエデ", "リク", "メイ", "カイト", "リコ", "ヤマト", "ユイナ"];
const SRC = ["エン転職", "バイトル", "Indeed", "タウンワーク", "マイナビ"];
const JOB = ["動画編集", "営業事務", "Webマーケター", "SNS運用", "カスタマーサポート"];
const STAFF = ["デモ太郎", "デモ花子", "サンプル次郎"];
const OB = ["山田", "佐藤", "中島", "大西"];

const pad = (n: number) => String(n).padStart(2, "0");
const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
const mdw = (d: Date) => `${md(d)}(${WD[d.getDay()]})`;
const dayAt = (off: number, h = 10, m = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + off);
  d.setHours(h, m, 0, 0);
  return d;
};
const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `demo-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function base(i: number): Row {
  const now = new Date().toISOString();
  const age = String(21 + ((i * 7) % 15));
  return {
    id: uuid(),
    name_kanji: `${LAST[i % LAST.length]} ${FIRST[i % FIRST.length]}`,
    name_kana: `${LAST_K[i % LAST.length]}${FIRST_K[i % FIRST.length]}`,
    gender: i % 2 ? "女性" : "男性",
    age,
    phone: `090${pad((i * 37) % 100)}00${pad((i * 13) % 100)}${pad(i % 100)}`.slice(0, 11),
    email: `demo${i + 1}@example.com`,
    address: i % 3 ? "東京都豊島区" : "大阪府大阪市北区",
    location: i % 3 ? "東京" : "大阪",
    source: SRC[i % SRC.length],
    desired_job: JOB[i % JOB.length],
    job_title: JOB[i % JOB.length],
    job: "飲食店アルバイト",
    current_status: i % 4 ? "フリーター" : "大学4年",
    company: i % 4 === 3 ? "universe" : "Antrace",
    staff: STAFF[i % STAFF.length],
    days_per_week: `週${3 + (i % 3)}`,
    start_available: "すぐ",
    apply_date: md(dayAt(-(i % 10))),
    pass_first: false,
    visited: false,
    hired: false,
    pass_notified: false,
    orientation_done: false,
    ceo_done: false,
    started: false,
    stage: "応募",
    active: true,
    in_call: false,
    archived_at: null,
    hold_since: null,
    check_reason: null,
    next_call_at: null,
    first_at: null,
    second_interview_at: null,
    sources: "デモ",
    created_at: new Date(Date.now() - i * 3600000).toISOString(),
    updated_at: now,
  };
}

function seed(): { applicants: Row[]; calls: Row[] } {
  const apps: Row[] = [];
  let i = 0;
  // 応募管理・対応中（一次前）
  for (let k = 0; k < 8; k++) apps.push({ ...base(i++), in_call: true, next_call_at: k < 2 ? dayAt(0, 18, 0).toISOString() : null });
  // 一次通過 → OB（二次面接）予定：今日〜数日後と、過去数日
  const slots: [number, number][] = [[0, 11], [0, 14], [0, 17], [1, 10], [1, 15], [2, 13], [3, 19], [-1, 12], [-1, 16], [-2, 14], [-3, 11]];
  slots.forEach(([off, h], k) => {
    const d = dayAt(off, h);
    const past = off < 0;
    apps.push({
      ...base(i++),
      pass_first: true,
      stage: past && k % 2 ? "来社" : "一次通過",
      visited: past && k % 2 === 1,
      first_at: mdw(dayAt(off - 3, 15)),
      second_interview_at: `${mdw(d)} ${pad(h)}:00`,
      meet_type: k % 4 === 0 ? "zoom" : "対面",
      ob_person: past ? OB[k % OB.length] : off === 0 ? OB[k % OB.length] : null,
      ob_visit: past ? (k % 3 ? "来社" : "来社なし") : null,
      interview_done: past ? (k % 3 ? "実施" : "未実施") : null,
      ob_result: past && k % 3 ? (k % 2 ? "○" : "△") : null,
    });
  });
  // 採用管理：進んでいる人
  const later: Partial<Row>[] = [
    { stage: "採用", visited: true, hired: true, close_result: "クローズ" },
    { stage: "合格連絡", visited: true, hired: true, pass_notified: true, pass_contact: "〇", orientation: md(dayAt(4)) },
    { stage: "オリテ", visited: true, hired: true, pass_notified: true, orientation_done: true, pass_contact: "〇" },
    { stage: "社長面談", visited: true, hired: true, pass_notified: true, orientation_done: true, ceo_done: true, pass_contact: "〇" },
    { stage: "スタート", visited: true, hired: true, pass_notified: true, orientation_done: true, ceo_done: true, started: true, pass_contact: "〇", start: md(dayAt(-5)) },
  ];
  later.forEach((p) => apps.push({ ...base(i++), pass_first: true, second_interview_at: `${mdw(dayAt(-8))} 14:00`, ob_person: OB[i % OB.length], ...p }));
  // 脱落
  apps.push({ ...base(i++), pass_first: true, active: false, end_type: "脱落", dropout_reason: "連絡が取れない" });

  const calls: Row[] = apps.slice(0, 8).flatMap((a, k) =>
    k % 2 ? [{ id: uuid(), applicant_id: a.id, at: new Date(Date.now() - 2 * 3600000).toISOString(), result: "留守", memo: null }] : []
  );
  return { applicants: apps, calls };
}

// ===== 保存 =====
let mem: Record<string, Row[]> | null = null;
function db(): Record<string, Row[]> {
  if (mem) return mem;
  try {
    const s = localStorage.getItem(KEY);
    if (s) return (mem = JSON.parse(s));
  } catch {}
  mem = seed();
  save();
  return mem;
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(mem));
  } catch {}
}
export function demoReset() {
  mem = seed();
  save();
  try {
    localStorage.removeItem("ob-events");
  } catch {}
}
const table = (t: string) => (db()[t] ??= []);

// ===== Supabaseっぽい読み書き（アプリで使っている分だけ） =====
const isNullish = (v: any) => v === null || v === undefined;
function cmp(a: any, b: any): number {
  if (typeof a === "number" && !isNaN(Number(b))) return a - Number(b);
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}
function lit(v: any): any {
  if (v === "null") return null;
  if (v === "true") return true;
  if (v === "false") return false;
  return v;
}
const eqv = (x: any, v: any) => {
  v = lit(v);
  if (isNullish(v)) return isNullish(x);
  if (typeof v === "boolean") return x === v;
  return !isNullish(x) && String(x) === String(v);
};
const likeRe = (p: string) => new RegExp(`^${String(p).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[*%]/g, ".*")}$`, "i");

function test(op: string, x: any, v: any): boolean {
  switch (op) {
    case "eq":
      return eqv(x, v);
    case "neq":
      return !isNullish(x) && !eqv(x, v);
    case "is":
      return eqv(x, v);
    case "lt":
      return !isNullish(x) && cmp(x, v) < 0;
    case "lte":
      return !isNullish(x) && cmp(x, v) <= 0;
    case "gt":
      return !isNullish(x) && cmp(x, v) > 0;
    case "gte":
      return !isNullish(x) && cmp(x, v) >= 0;
    case "ilike":
    case "like":
      return !isNullish(x) && likeRe(v).test(String(x));
    case "in":
      return (Array.isArray(v) ? v : String(v).replace(/^\(|\)$/g, "").split(",")).some((y: any) => eqv(x, y));
    default:
      return true;
  }
}
// "a.eq.1,b.not.is.null" の形
function orFilter(s: string): (r: Row) => boolean {
  const parts = s.split(",").map((tok) => {
    const p = tok.split(".");
    const col = p[0];
    let i = 1;
    let neg = false;
    if (p[i] === "not") {
      neg = true;
      i++;
    }
    const op = p[i];
    const val = p.slice(i + 1).join(".");
    return (r: Row) => test(op, r[col], val) !== neg;
  });
  return (r) => parts.some((f) => f(r));
}

type Res = { data: any; error: { message: string } | null; count?: number | null };

class Query implements PromiseLike<Res> {
  private filters: ((r: Row) => boolean)[] = [];
  private orders: { col: string; asc: boolean; nullsFirst: boolean }[] = [];
  private from_ = 0;
  private to_: number | null = null;
  private op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private payload: any = null;
  private count_ = false;
  private head_ = false;
  private single_: "" | "single" | "maybe" = "";
  private returning = false;
  constructor(private t: string) {}

  select(_cols?: string, o?: { count?: string; head?: boolean }) {
    if (this.op !== "select") this.returning = true;
    if (o?.count) this.count_ = true;
    if (o?.head) this.head_ = true;
    return this;
  }
  insert(v: any) {
    this.op = "insert";
    this.payload = v;
    return this;
  }
  upsert(v: any) {
    this.op = "upsert";
    this.payload = v;
    return this;
  }
  update(v: any) {
    this.op = "update";
    this.payload = v;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(c: string, v: any) {
    this.filters.push((r) => test("eq", r[c], v));
    return this;
  }
  neq(c: string, v: any) {
    this.filters.push((r) => test("neq", r[c], v));
    return this;
  }
  is(c: string, v: any) {
    this.filters.push((r) => test("is", r[c], v));
    return this;
  }
  lt(c: string, v: any) {
    this.filters.push((r) => test("lt", r[c], v));
    return this;
  }
  lte(c: string, v: any) {
    this.filters.push((r) => test("lte", r[c], v));
    return this;
  }
  gt(c: string, v: any) {
    this.filters.push((r) => test("gt", r[c], v));
    return this;
  }
  gte(c: string, v: any) {
    this.filters.push((r) => test("gte", r[c], v));
    return this;
  }
  ilike(c: string, v: any) {
    this.filters.push((r) => test("ilike", r[c], v));
    return this;
  }
  in(c: string, v: any[]) {
    this.filters.push((r) => test("in", r[c], v));
    return this;
  }
  not(c: string, op: string, v: any) {
    this.filters.push((r) => !test(op, r[c], v));
    return this;
  }
  filter(c: string, op: string, v: any) {
    this.filters.push((r) => test(op, r[c], v));
    return this;
  }
  match(o: Row) {
    for (const [c, v] of Object.entries(o)) this.eq(c, v);
    return this;
  }
  or(s: string) {
    this.filters.push(orFilter(s));
    return this;
  }
  order(col: string, o?: { ascending?: boolean; nullsFirst?: boolean }) {
    const asc = o?.ascending ?? true;
    this.orders.push({ col, asc, nullsFirst: o?.nullsFirst ?? !asc });
    return this;
  }
  range(a: number, b: number) {
    this.from_ = a;
    this.to_ = b;
    return this;
  }
  limit(n: number) {
    this.to_ = this.from_ + n - 1;
    return this;
  }
  single() {
    this.single_ = "single";
    return this;
  }
  maybeSingle() {
    this.single_ = "maybe";
    return this;
  }

  private run(): Res {
    const rows = table(this.t);
    const hit = (r: Row) => this.filters.every((f) => f(r));
    const now = new Date().toISOString();
    let out: Row[] = [];
    if (this.op === "insert" || this.op === "upsert") {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[];
      for (const v of list) {
        const ex = this.op === "upsert" && v.id ? rows.find((r) => r.id === v.id) : null;
        if (ex) {
          Object.assign(ex, v, { updated_at: now });
          out.push(ex);
          continue;
        }
        const r: Row =
          this.t === "applicants"
            ? { ...base(rows.length), name_kanji: null, name_kana: null, phone: null, email: null, staff: null, sources: null, id: uuid(), created_at: now, updated_at: now, ...v }
            : { id: uuid(), at: now, created_at: now, ...v };
        rows.push(r);
        out.push(r);
      }
      save();
    } else if (this.op === "update") {
      out = rows.filter(hit);
      for (const r of out) Object.assign(r, this.payload, this.t === "applicants" ? { updated_at: now } : {});
      save();
    } else if (this.op === "delete") {
      out = rows.filter(hit);
      const del = new Set(out);
      db()[this.t] = rows.filter((r) => !del.has(r));
      if (this.t === "applicants") db().calls = table("calls").filter((c) => !out.some((a) => a.id === c.applicant_id));
      save();
    } else {
      out = rows.filter(hit);
      for (const o of [...this.orders].reverse())
        out = [...out].sort((a, b) => {
          const x = a[o.col];
          const y = b[o.col];
          if (isNullish(x) || isNullish(y)) return isNullish(x) === isNullish(y) ? 0 : isNullish(x) === o.nullsFirst ? -1 : 1;
          const c = cmp(x, y);
          return o.asc ? c : -c;
        });
    }
    const count = out.length;
    if (this.op === "select") out = out.slice(this.from_, this.to_ === null ? undefined : this.to_ + 1);
    const copy = JSON.parse(JSON.stringify(out));
    if (this.single_) {
      if (copy.length !== 1 && this.single_ === "single") return { data: null, error: { message: "見つかりません" } };
      return { data: copy[0] ?? null, error: null };
    }
    if (this.op !== "select" && !this.returning) return { data: null, error: null };
    return { data: this.head_ ? null : copy, error: null, count: this.count_ ? count : null };
  }
  then<A = Res, B = never>(ok?: ((v: Res) => A | PromiseLike<A>) | null, ng?: ((e: any) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(ok, ng);
  }
}

export function demoClient(): any {
  return {
    from: (t: string) => new Query(t),
    // リアルタイム更新はなし（自分の端末だけなので）
    channel: () => {
      const ch: any = { on: () => ch, subscribe: () => ch, unsubscribe: async () => "ok" };
      return ch;
    },
    removeChannel: async () => "ok",
    auth: {
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        const id = String(email ?? "").split("@")[0];
        const r = await fetch("/api/demo-login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, password }) });
        return r.ok ? { data: {}, error: null } : { data: {}, error: { message: "Invalid login credentials" } };
      },
      signOut: async () => {
        await fetch("/api/demo-login", { method: "DELETE" });
        return { error: null };
      },
      getUser: async () => ({ data: { user: { id: "demo", email: "demo" } }, error: null }),
      getSession: async () => ({ data: { session: { user: { id: "demo" } } }, error: null }),
    },
  };
}

// ===== /api/ の代わり（ブラウザの中で返す） =====
const json = (v: any, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

function obEvents(): Row[] {
  const now = Date.now();
  return table("applicants")
    .filter((a) => a.second_interview_at && a.location)
    .map((a) => {
      const m = String(a.second_interview_at).normalize("NFKC").match(/(\d{1,2})\/(\d{1,2})(?!\/|\d).*?(\d{1,2}):(\d{2})/);
      if (!m) return null;
      const d = new Date();
      d.setMonth(+m[1] - 1, +m[2]);
      d.setHours(+m[3], +m[4], 0, 0);
      if (d.getTime() - now > 60 * 864e5) d.setFullYear(d.getFullYear() - 1);
      const t = d.getTime();
      if (Math.abs(t - now) > 20 * 864e5) return null;
      const title = `${a.company || "Antrace"}${String(a.name_kana ?? "").replace(/\s/g, "")}(${a.age ?? ""})`;
      return { uuid: `demo-${a.id}`, title, start: t, area: a.location === "大阪" ? "大阪" : "東京", applicant_id: a.id, zoom: /zoom/i.test(a.meet_type ?? "") };
    })
    .filter(Boolean) as Row[];
}

async function api(path: string, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? "GET").toUpperCase();
  const body = (() => {
    try {
      return init?.body ? JSON.parse(String(init.body)) : {};
    } catch {
      return {};
    }
  })();
  if (path.startsWith("/api/timetree/move")) {
    const m = String(body.at ?? "").match(/^\d{4}-(\d{2})-(\d{2})T(\d{2}:\d{2})$/);
    if (!m) return json({ error: "日時の形が正しくありません" }, 400);
    const label = `${+m[1]}/${+m[2]} ${m[3]}`;
    const patch = body.kind === "first" ? { first_at: label } : { second_interview_at: label };
    await new Query("applicants").update(patch).eq("id", body.id);
    return json({ ok: true, message: `TimeTreeの予定を ${label} に動かしました（デモ）`, patch });
  }
  if (path.startsWith("/api/timetree/first-result")) return json({ ok: true, title: `${body.result ?? ""}：（デモ）` });
  if (path.startsWith("/api/timetree/ob")) return json({ events: obEvents() });
  if (path.startsWith("/api/timetree/create")) return json({ results: (body.items ?? [{}]).map(() => ({ ok: true, uuid: `demo-${uuid()}` })) });
  if (path.startsWith("/api/timetree")) return json({ total: 0, updated: [] });
  if (path.startsWith("/api/sheet")) return json({ ok: true, hits: [] });
  if (path.startsWith("/api/register")) {
    const f = body.f ?? {};
    if (!f.name_kanji?.trim() && !f.name_kana?.trim()) return json({ error: "名前（漢字かカナ）は必須です" }, 400);
    const ng = body.exclude ? { active: false, end_type: "不採用", dropout_reason: `対象外（${body.exclude}）` } : { active: true, in_call: true };
    const payload = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === "string" ? v.trim() || null : v]));
    await new Query("applicants").insert({ ...payload, stage: "応募", ...ng, sources: "応募管理アプリ" });
    return json({ done: `${f.name_kanji || f.name_kana} をアプリに登録しました（デモなのでスプシ・TimeTreeには送っていません）`, hits: [] });
  }
  if (path.startsWith("/api/extract")) {
    // デモ：画像の中身は見ずに、架空の応募者を1人返す
    await new Promise((r) => setTimeout(r, 1500));
    return json({
      people: [
        { name_kanji: "森 優花", name_kana: "モリユウカ", gender: "女", age: "24", phone: "090-1234-5678", email: "mori@example.com", location: "東京", media: "Indeed", job_title: "動画編集", apply_date: new Date().toISOString().slice(0, 10), images: [0] },
      ],
    });
  }
  if (path.startsWith("/api/notes")) return json({ error: "デモ版ではメモの読み取りは使えません" }, 400);
  // 日報・月報（デモ：端末の中のデータで集計。履歴は端末に保存）
  if (path.startsWith("/api/report")) {
    const { buildReport, DEFAULT_SETTINGS, todayJst } = await import("@/lib/report");
    const settings = { ...DEFAULT_SETTINGS, ...(table("report_settings")[0]?.value ?? {}) };
    const calc = (day: string) => buildReport(table("applicants") as any, [], table("report_answers") as any, settings, day);
    if (path.startsWith("/api/report/answer")) {
      const list = table("report_answers");
      const i = list.findIndex((a) => a.applicant_id === body.applicantId && a.kind === body.kind && a.ref === (body.ref ?? ""));
      const row = { applicant_id: body.applicantId, kind: body.kind, ref: body.ref ?? "", answer: body.answer, note: body.note ?? null, fp: body.fp };
      if (i >= 0) list[i] = row;
      else list.push(row);
      if (body.toData && body.kind === "first" && ["通過", "落ち", "辞退"].includes(body.answer))
        await new Query("applicants").update(body.answer === "通過" ? { pass_first: true, stage: "一次通過" } : body.answer === "落ち" ? { active: false, end_type: "不採用" } : { active: false, end_type: "脱落", dropout_reason: "辞退" }).eq("id", body.applicantId);
      if (body.toData && body.kind === "first_reason") await new Query("applicants").update({ dropout_reason: body.answer }).eq("id", body.applicantId);
      save();
      return json({ ok: true });
    }
    if (path.startsWith("/api/report/settings")) {
      table("report_settings")[0] = { key: "main", value: body };
      save();
      return json({ ok: true });
    }
    if (path.startsWith("/api/report/save")) {
      const r = calc(body.date);
      const status = r.questions.length ? "確認待ち" : "作成完了";
      const runs = table("report_runs");
      const last = runs.filter((x) => x.target_date === body.date).at(-1);
      if (last && last.daily === r.dailyText && last.monthly === r.monthlyText && last.status === status) return json({ saved: false, status });
      runs.push({ id: uuid(), target_date: body.date, created_at: new Date().toISOString(), status, pending: r.questions.length, daily: r.dailyText, monthly: r.monthlyText, auto: false });
      save();
      return json({ saved: true, status });
    }
    const day = new URL(path, "http://x").searchParams.get("date") || todayJst();
    const rows = table("applicants");
    return json({
      result: calc(day),
      settings,
      fetchedAt: new Date().toISOString(),
      companies: [...new Set(rows.map((r) => (r.company ?? "").trim() || "Antrace"))],
      areas: [...new Set(rows.map((r) => (r.location ?? "").trim()).filter((l) => l && l !== "東京" && l !== "大阪"))],
      runs: table("report_runs").filter((x) => x.target_date === day).slice().reverse(),
    });
  }
  if (path.startsWith("/api/blacklist")) return json({ ok: true });
  if (path.startsWith("/api/me")) return method === "GET" ? json({ uid: "demo", id: "demo", name: "デモユーザー", admin: true }) : json({ ok: true });
  if (path.startsWith("/api/users")) return method === "GET" ? json({ users: [{ uid: "demo", id: "demo", name: "デモユーザー", admin: true }] }) : json({ error: "デモ版ではユーザーを変更できません" }, 400);
  if (path.startsWith("/api/auth/setup")) return json({ ok: true, needSetup: false });
  return json({ ok: true });
}

let installed = false;
export function installDemoFetch() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const orig = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(u, location.origin);
    if (path.origin === location.origin && path.pathname.startsWith("/api/") && path.pathname !== "/api/demo-login") return api(path.pathname + path.search, init);
    return orig(input, init);
  };
}
