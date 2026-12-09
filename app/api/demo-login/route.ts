// デモ版のログイン（ID・パスは1つだけ）。合っていればクッキーを付ける
const ID = "antracedemo";
const PW = "havefun";
const DEMO_COOKIE = "demo_auth";
const DEMO = process.env.NEXT_PUBLIC_DEMO === "1" || !process.env.NEXT_PUBLIC_SUPABASE_URL;

export async function POST(req: Request) {
  if (!DEMO) return Response.json({ error: "not found" }, { status: 404 });
  const { id, password } = (await req.json().catch(() => ({}))) as { id?: string; password?: string };
  if (String(id ?? "").trim().toLowerCase() !== ID || password !== PW) return Response.json({ error: "IDかパスワードが違います" }, { status: 401 });
  const res = Response.json({ ok: true });
  res.headers.append("Set-Cookie", `${DEMO_COOKIE}=1; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`);
  return res;
}

export async function DELETE() {
  const res = Response.json({ ok: true });
  res.headers.append("Set-Cookie", `${DEMO_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  return res;
}
