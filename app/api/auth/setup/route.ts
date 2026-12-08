import { admin } from "@/lib/admin";
import { idToEmail, idError, PW_MIN } from "@/lib/auth";

export const runtime = "nodejs";

// アカウントが1つもないときだけ、最初の1人をログイン画面から作れる
async function count() {
  const { data, error } = await admin().auth.admin.listUsers({ page: 1, perPage: 1 });
  if (error) throw new Error(error.message);
  return data.users.length;
}

export async function GET() {
  try {
    return Response.json({ needed: (await count()) === 0 });
  } catch (e) {
    return Response.json({ needed: false, error: (e as Error).message });
  }
}

export async function POST(req: Request) {
  try {
    const { id, password, name } = (await req.json()) as { id?: string; password?: string; name?: string };
    const uid = (id ?? "").trim().toLowerCase();
    const bad = idError(uid);
    if (bad) return Response.json({ error: bad }, { status: 400 });
    if ((password ?? "").length < PW_MIN) return Response.json({ error: `パスワードは${PW_MIN}文字以上で` }, { status: 400 });
    if ((await count()) > 0) return Response.json({ error: "すでにアカウントがあります" }, { status: 403 });
    const { error } = await admin().auth.admin.createUser({ email: idToEmail(uid), password, email_confirm: true, user_metadata: { name: name?.trim() || uid }, app_metadata: { role: "admin" } });
    if (error) return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
