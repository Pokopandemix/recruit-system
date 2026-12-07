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
};

export async function ttLogin(email: string, password: string): Promise<string> {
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

export async function ttEvents(session: string, calendarId: string): Promise<TTEvent[]> {
  const out: TTEvent[] = [];
  let since: string | null = null;
  for (let i = 0; i < 50; i++) {
    const j = await get(`/calendar/${calendarId}/events/sync${since ? `?since=${since}` : ""}`, session);
    out.push(...(j.events ?? []));
    if (j.chunk !== true) break;
    since = j.since;
  }
  return out;
}

// ===== 予定の作成 =====
async function send(path: string, session: string, method: string, body: unknown) {
  return fetch(`${BASE}${path}`, {
    method,
    headers: { ...HEADERS, Cookie: `_session_id=${session}` },
    body: JSON.stringify(body),
  });
}

// グレーのラベルを探す（色の彩度が低いもの）
function isGray(color: unknown): boolean {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(color ?? ""));
  if (!m) return false;
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16));
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return max - min < 30 && max > 60 && max < 235;
}
type Label = { id: number | string; name?: string; color?: string };
// 配列・{labels:[...]}・{id: {...}} のどの形でも配列にする
function toLabels(x: unknown): Label[] {
  if (Array.isArray(x)) return x.filter((l) => l && typeof l === "object" && "id" in l) as Label[];
  if (x && typeof x === "object") {
    const o = x as Record<string, unknown>;
    if (o.labels) return toLabels(o.labels);
    return toLabels(Object.values(o));
  }
  return [];
}
export async function ttGrayLabel(session: string, calendarId: string): Promise<{ gray: Label | null; all: Label[] }> {
  let labels: Label[] = [];
  try {
    const j = await get("/calendars?since=0", session);
    const cal = toArrCal(j.calendars).find((c) => String(c.id) === calendarId);
    labels = toLabels(cal?.labels);
  } catch {}
  if (!labels.length) {
    try {
      labels = toLabels(await get(`/calendar/${calendarId}/labels`, session));
    } catch {}
  }
  const gray = labels.find((l) => isGray(l.color)) ?? labels.find((l) => /グレー|gray|grey/i.test(l.name ?? "")) ?? null;
  return { gray, all: labels };
}
function toArrCal(x: unknown): { id: unknown; labels?: unknown }[] {
  return Array.isArray(x) ? x : x && typeof x === "object" ? (Object.values(x) as { id: unknown }[]) : [];
}

export type NewEvent = { title: string; note: string; start: number; minutes: number };

// 既存の予定の形をお手本にして作る（必要な項目を合わせるため）
export async function ttCreateEvents(session: string, calendarId: string, items: NewEvent[]) {
  const [{ gray: label, all }, events] = await Promise.all([
    ttGrayLabel(session, calendarId).catch(() => ({ gray: null, all: [] as Label[] })),
    ttEvents(session, calendarId).catch(() => [] as TTEvent[]),
  ]);
  const sample = (events.filter((e) => !e.all_day).slice(-1)[0] ?? {}) as Record<string, unknown>;
  const results: { title: string; ok: boolean; error?: string }[] = [];
  for (const it of items) {
    const ev = {
      uuid: crypto.randomUUID().replace(/-/g, ""),
      calendar_id: Number(calendarId),
      category: sample.category ?? 1,
      attendees: sample.attendees ?? [],
      title: it.title,
      note: it.note,
      location: "",
      url: "",
      all_day: false,
      start_at: it.start,
      start_timezone: "Asia/Tokyo",
      end_at: it.start + it.minutes * 60000,
      end_timezone: "Asia/Tokyo",
      label_id: label?.id ?? sample.label_id ?? 1,
      alerts: [],
      recurrences: [],
      file_uuids: [],
    };
    let res = await send(`/calendar/${calendarId}/event`, session, "POST", ev);
    if (!res.ok && res.status !== 401) res = await send(`/calendar/${calendarId}/events`, session, "POST", ev);
    if (res.ok) results.push({ title: it.title, ok: true });
    else {
      const t = (await res.text().catch(() => "")).slice(0, 200);
      results.push({ title: it.title, ok: false, error: `TimeTree登録失敗 (${res.status}) ${t}` });
    }
  }
  return {
    label: label ? `${label.name ?? ""} ${label.color ?? ""}` : null,
    labels: all.map((l) => `${l.id}:${l.name ?? ""}:${l.color ?? ""}`),
    results,
  };
}
