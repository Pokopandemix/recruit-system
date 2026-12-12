// TimeTree 非公式API（Web版が使っている内部API）。仕様変更で動かなくなる可能性あり
const BASE = "https://timetreeapp.com/api/v1";
const HEADERS = { "Content-Type": "application/json", "X-Timetreea": "web/2.1.0/ja" };

export type TTEvent = {
  uuid: string;
  title: string;
  note?: string | null;
  location?: string | null;
  start_at: number;
  all_day: boolean;
  start_timezone?: string;
  label_id?: number;
  created_at?: number | string;
};

// ログインはしすぎると止められる（-495）ので、セッションを使い回す。
// サーバーのメモリ → Supabase（report_settings の key="tt_session"）→ 新しくログイン の順
let sessMemo: { sid: string; checked: number } | null = null;
async function sessionWorks(sid: string): Promise<boolean> {
  const res = await fetch(`${BASE}/calendars?since=0`, { headers: { ...HEADERS, Cookie: `_session_id=${sid}` } }).catch(() => null);
  return !!res?.ok;
}
export async function ttLogin(email: string, password: string): Promise<string> {
  if (sessMemo && Date.now() - sessMemo.checked < 10 * 60e3) return sessMemo.sid;
  const { supabase } = await import("@/lib/supabase");
  const saved = await supabase.from("report_settings").select("value").eq("key", "tt_session").maybeSingle().then((r) => (r.data?.value as { sid?: string } | null)?.sid ?? null, () => null);
  for (const sid of [sessMemo?.sid, saved]) {
    if (sid && (await sessionWorks(sid))) {
      sessMemo = { sid, checked: Date.now() };
      return sid;
    }
  }
  const sid = await ttLoginFresh(email, password);
  sessMemo = { sid, checked: Date.now() };
  await supabase.from("report_settings").upsert({ key: "tt_session", value: { sid, at: new Date().toISOString() } }).then(() => null, () => null);
  return sid;
}
async function ttLoginFresh(email: string, password: string): Promise<string> {
  const res = await fetch(`${BASE}/auth/email/signin`, {
    method: "PUT",
    headers: HEADERS,
    body: JSON.stringify({ uid: email, password, uuid: crypto.randomUUID().replace(/-/g, "") }),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    const code = j?.error?.code;
    if (code === -702) throw new Error("TimeTreeのメールかパスワードが違います");
    if (code === -495) throw new Error("TimeTreeへのログインが多すぎます。少し待ってください");
    throw new Error(`TimeTreeログイン失敗 (${res.status})`);
  }
  const cookies = res.headers.getSetCookie?.() ?? [res.headers.get("set-cookie") ?? ""];
  for (const c of cookies) {
    const m = /_session_id=([^;]+)/.exec(c);
    if (m) return m[1];
  }
  throw new Error("TimeTreeのセッションが取れませんでした");
}

async function get(path: string, session: string) {
  const res = await fetch(`${BASE}${path}`, { headers: { ...HEADERS, Cookie: `_session_id=${session}` } });
  if (!res.ok) throw new Error(`TimeTree取得失敗 (${res.status})`);
  return res.json();
}

// URLの英数字コード（例: n5to5YWdpzwu）か数値IDからカレンダーIDを探す
export async function ttCalendarId(session: string, code: string): Promise<string> {
  const j = await get("/calendars?since=0", session);
  const cals: Record<string, unknown>[] = j.calendars ?? [];
  const hit = cals.find((c) => Object.values(c).some((v) => String(v) === code));
  if (!hit) throw new Error("TimeTreeのカレンダーが見つかりません");
  return String(hit.id);
}

// from: "0" を渡すと過去分もすべて取る（重い）
export async function ttEvents(session: string, calendarId: string, from: string | null = null): Promise<TTEvent[]> {
  const out: TTEvent[] = [];
  let since: string | null = from;
  for (let i = 0; i < 200; i++) {
    const j = await get(`/calendar/${calendarId}/events/sync${since ? `?since=${since}` : ""}`, session);
    out.push(...(j.events ?? []));
    if (j.chunk !== true) break;
    since = j.since;
  }
  return out;
}

// ===== 予定の作成 =====
// 書き込みにはWeb画面のCSRFトークンが必要。
// 画面を開いたときにセッションが差し替わることがあるので、新しいセッションも一緒に使う
const csrfCache = new Map<string, { csrf: string; session: string }>();
async function ttCsrf(session: string, fresh = false): Promise<{ csrf: string; session: string }> {
  const hit = !fresh && csrfCache.get(session);
  if (hit) return hit;
  let cur = session;
  for (const url of ["https://timetreeapp.com/calendars", "https://timetreeapp.com/"]) {
    const res = await fetch(url, { headers: { Cookie: `_session_id=${cur}`, Accept: "text/html" }, redirect: "manual" }).catch(() => null);
    if (!res) continue;
    for (const c of res.headers.getSetCookie?.() ?? [res.headers.get("set-cookie") ?? ""]) {
      const m = /_session_id=([^;]+)/.exec(c);
      if (m && m[1]) cur = m[1];
    }
    const html = await res.text().catch(() => "");
    const m = /<meta\s+name="csrf-token"\s+content="([^"]+)"/.exec(html);
    if (m) {
      const v = { csrf: m[1], session: cur };
      csrfCache.set(session, v);
      return v;
    }
  }
  return { csrf: "", session: cur };
}
async function send(path: string, session: string, method: string, body?: unknown, fresh = false) {
  const t = await ttCsrf(session, fresh);
  return fetch(`${BASE}${path}`, {
    method,
    headers: { ...HEADERS, Cookie: `_session_id=${t.session}`, ...(t.csrf ? { "X-CSRF-Token": t.csrf } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function ttUserId(session: string): Promise<string | number | null> {
  try {
    const j = await get("/user", session);
    return j?.user?.id ?? j?.id ?? null;
  } catch {
    return null;
  }
}

// 色は "#RRGGBB" か 整数（例 16629805）で来る
const hex = (c: unknown) => (typeof c === "number" ? c.toString(16).padStart(6, "0") : String(c ?? ""));
// グレーのラベルを探す（色の彩度が低いもの）
function isGray(color: unknown): boolean {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex(color));
  if (!m) return false;
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16));
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return max - min < 30 && max > 60 && max < 235;
}
// 色相で紫・黄色のラベルを探す
function hue(color: unknown): { h: number; sat: number } | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex(color));
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return { h: 0, sat: 0 };
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return { h, sat: d / max };
}
export type TTColor = "gray" | "purple" | "yellow";
function pickLabel(labels: Label[], color: TTColor, gray: Label | null): Label | null {
  // 名前優先：二次面接は「大阪面接」「東京面接」、登録時は「一次面談」
  const named = { gray: /一次面談/, purple: /大阪面接/, yellow: /東京面接/ }[color];
  const byName = labels.find((l) => named.test(l.name ?? ""));
  if (byName) return byName;
  if (color === "gray") return gray;
  const [lo, hi, word] = color === "purple" ? [255, 310, /紫|パープル|purple|violet/i] : [40, 65, /黄|イエロー|yellow/i];
  return (
    labels.find((l) => {
      const c = hue(l.color);
      return c && c.sat > 0.2 && c.h >= lo && c.h <= hi;
    }) ??
    labels.find((l) => word.test(l.name ?? "")) ??
    null
  );
}
type Label = { id: number | string; name?: string; color?: string };
// 二次面接のラベル（東京＝黄色・大阪＝紫）
export function ttObLabels(labels: Label[]): { tokyo: number | null; osaka: number | null } {
  const id = (l: Label | null) => (l ? Number(l.id) : null);
  return { tokyo: id(pickLabel(labels, "yellow", null)), osaka: id(pickLabel(labels, "purple", null)) };
}
// 色の役割：グレー＝一次面談、黄色＝東京二次、紫＝大阪二次
export async function ttRoleLabels(session: string, calendarId: string): Promise<{ first: number | null; tokyo: number | null; osaka: number | null }> {
  const { gray, all } = await ttGrayLabel(session, calendarId);
  const g = pickLabel(all, "gray", gray);
  return { first: g ? Number(g.id) : null, ...ttObLabels(all) };
}
// 配列・{labels:[...]}・{id: {...}} のどの形でも配列にする
function toLabels(x: unknown): Label[] {
  if (Array.isArray(x)) return x.filter((l) => l && typeof l === "object" && "id" in l) as Label[];
  if (x && typeof x === "object") {
    const o = x as Record<string, unknown>;
    if (o.calendar_labels) return toLabels(o.calendar_labels);
    if (o.labels) return toLabels(o.labels);
    return toLabels(Object.values(o));
  }
  return [];
}
export async function ttGrayLabel(session: string, calendarId: string): Promise<{ gray: Label | null; all: Label[] }> {
  let labels: Label[] = [];
  try {
    labels = toLabels(await get(`/calendar/${calendarId}/labels`, session));
  } catch {}
  if (!labels.length) {
    try {
      const j = await get("/calendars?since=0", session);
      const cal = toArrCal(j.calendars).find((c) => String(c.id) === calendarId);
      labels = toLabels(cal?.labels);
    } catch {}
  }
  const gray = labels.find((l) => isGray(l.color)) ?? labels.find((l) => /グレー|gray|grey/i.test(l.name ?? "")) ?? null;
  return { gray, all: labels };
}
function toArrCal(x: unknown): { id: unknown; labels?: unknown }[] {
  return Array.isArray(x) ? x : x && typeof x === "object" ? (Object.values(x) as { id: unknown }[]) : [];
}

export type NewEvent = { title: string; note: string; start: number; minutes: number; color?: TTColor; uuid?: string };

export async function ttDeleteEvent(session: string, calendarId: string, id: string) {
  const res = await send(`/calendar/${calendarId}/event/${id}`, session, "DELETE");
  return res.ok || res.status === 404;
}

// 既存の予定の形をお手本にして作る（必要な項目を合わせるため）
export async function ttCreateEvents(session: string, calendarId: string, items: NewEvent[]) {
  const [{ gray: label, all }, me, csrf, events] = await Promise.all([
    ttGrayLabel(session, calendarId).catch(() => ({ gray: null, all: [] as Label[] })),
    ttUserId(session),
    ttCsrf(session).then((t) => t.csrf).catch(() => ""),
    ttEvents(session, calendarId).catch(() => [] as TTEvent[]),
  ]);
  // 既存の予定（お手本）：ラベルIDや参加者を合わせる
  const sample = (events.filter((e) => !e.all_day).slice(-1)[0] ?? {}) as Record<string, unknown>;
  const tried: string[] = [];
  const results: { title: string; ok: boolean; uuid?: string; error?: string }[] = [];
  for (const it of items) {
    const lb = pickLabel(all, it.color ?? "gray", label);
    const ev = {
      category: 1,
      title: it.title,
      all_day: false,
      start_at: it.start,
      start_timezone: "Asia/Tokyo",
      end_at: it.start + it.minutes * 60000,
      end_timezone: "Asia/Tokyo",
      label_id: Number(lb?.id ?? sample.label_id ?? 1),
      note: it.note,
      location: "",
      url: null,
      location_lat: null,
      location_lon: null,
      attendees: me != null ? [me] : ((sample.attendees as unknown[]) ?? []),
      recurrences: [],
      alerts: [],
      attachment: { virtual_user_attendees: [] },
      file_uuids: [],
    };
    // TimeTreeは時々422を返す（同じ内容でも通ったり通らなかったり）ので、間をあけて再試行
    let res: Response = new Response(null, { status: 599 });
    for (let n = 0; n < 4; n++) {
      if (n) await new Promise((r) => setTimeout(r, 1000 * n));
      // 2回目以降はトークンを取り直す
      res = await send(`/calendar/${calendarId}/event`, session, "POST", ev, n > 0);
      tried.push(String(res.status));
      if (res.ok || res.status !== 422) break;
    }
    if (res.ok) {
      // 返ってきた予定IDを保存（日時変更・削除用）
      const j = await res.json().catch(() => ({}));
      results.push({ title: it.title, ok: true, uuid: String(j?.event?.id ?? j?.event?.uuid ?? "") });
    }
    else {
      const t = (await res.text().catch(() => "")).slice(0, 200);
      results.push({ title: it.title, ok: false, error: `TimeTree登録失敗 (${res.status}) ${t}` });
    }
  }
  return {
    label: label ? `${label.name ?? ""} ${label.color ?? ""}` : null,
    labels: all.map((l) => `${l.id}:${l.name ?? ""}:${l.color ?? ""}`),
    results,
    debug: {
      csrf: csrf ? csrf.length : 0,
      me: me != null,
      events: events.length,
      sampleKeys: Object.keys(sample).slice(0, 40).join(","),
      sampleLabel: sample.label_id ?? null,
      tried,
    },
  };
}

// 予定のタイトルだけ変える（同期で取った予定の中身をそのまま送り、タイトルだけ差し替える）
export async function ttUpdateTitle(session: string, calendarId: string, raw: Record<string, unknown>, title: string) {
  return ttUpdateEvent(session, calendarId, raw, { title });
}
// 予定の一部（タイトル・メモなど）を変える
export async function ttUpdateEvent(session: string, calendarId: string, raw: Record<string, unknown>, patch: Record<string, unknown>): Promise<{ ok: boolean; status: number; error?: string }> {
  const id = String(raw.uuid ?? raw.id ?? "");
  const ev = { ...raw, ...patch };
  let res: Response = new Response(null, { status: 599 });
  for (let n = 0; n < 3; n++) {
    if (n) await new Promise((r) => setTimeout(r, 1000 * n));
    res = await send(`/calendar/${calendarId}/event/${id}`, session, "PUT", ev, n > 0);
    if (res.ok || res.status !== 422) break;
  }
  if (res.ok) return { ok: true, status: res.status };
  return { ok: false, status: res.status, error: (await res.text().catch(() => "")).slice(0, 200) };
}

// 予定にコメントを付ける（Web版と同じ：POST /calendar/{cid}/event/{eid}/activity に { attachment: { content }, id }）
export async function ttAddComment(session: string, calendarId: string, eventId: string, content: string): Promise<{ ok: boolean; status: number; error?: string }> {
  const body = { attachment: { content }, id: crypto.randomUUID().replace(/-/g, "") };
  let res: Response = new Response(null, { status: 599 });
  for (let n = 0; n < 3; n++) {
    if (n) await new Promise((r) => setTimeout(r, 1000 * n));
    res = await send(`/calendar/${calendarId}/event/${eventId}/activity`, session, "POST", { ...body, id: n ? crypto.randomUUID().replace(/-/g, "") : body.id }, n > 0);
    if (res.ok || res.status !== 422) break;
  }
  if (res.ok) return { ok: true, status: res.status };
  return { ok: false, status: res.status, error: (await res.text().catch(() => "")).slice(0, 200) };
}
