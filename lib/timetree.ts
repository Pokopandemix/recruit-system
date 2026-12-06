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
