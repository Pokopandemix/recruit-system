import { admin, currentUser, isAdmin } from "@/lib/admin";
import { emailToId, idToEmail, idError, PW_MIN } from "@/lib/auth";

export const runtime = "nodejs";

// アカウント管理（管理者だけ）
const fail = (msg: string, status = 400) => Response.json({ error: msg }, { status });
const denied = () => fail("この画面は管理者だけが使えます", 403);

export async function GET() {
  try {
    const me = await currentUser();
    if (!(await isAdmin(me))) return denied();
    const { data, error } = await admin().auth.admin.listUsers({ page: 1, perPage: 200 });
    if (error) return fail(error.message, 500);
    return Response.json({
      me: me?.id ?? null,
      users: data.users
        .map((u) => ({ uid: u.id, id: emailToId(u.email), name: (u.user_metadata?.name as string) || emailToId(u.email), last: u.last_sign_in_at ?? null }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    });
  } catch (e) {
    return fail((e as Error).message, 500);
  }
}

export async function POST(req: Request) {
  try {
    if (!(await isAdmin(await currentUser()))) return denied();
    const { id, password, name } = (await req.json()) as { id?: string; password?: string; name?: string };
    const uid = (id ?? "").trim().toLowerCase();
    const bad = idError(uid);
    if (bad) return Response.json({ error: bad }, { status: 400 });
    if ((password ?? "").length < PW_MIN) return fail(`パスワードは${PW_MIN}文字以上で`);
    const { error } = await admin().auth.admin.createUser({ email: idToEmail(uid), password, email_confirm: true, user_metadata: { name: name?.trim() || uid } });
    if (error) return fail(/already|exists|registered/i.test(error.message) ? "そのIDはもう使われています" : error.message);
    return Response.json({ ok: true });
  } catch (e) {
    return fail((e as Error).message, 500);
  }
}

export async function PATCH(req: Request) {
  try {
    if (!(await isAdmin(await currentUser()))) return denied();
    const { uid, password } = (await req.json()) as { uid?: string; password?: string };
    if (!uid) return fail("uidがありません");
    if ((password ?? "").length < PW_MIN) return fail(`パスワードは${PW_MIN}文字以上で`);
    const { error } = await admin().auth.admin.updateUserById(uid, { password });
    if (error) return fail(error.message);
    return Response.json({ ok: true });
  } catch (e) {
    return fail((e as Error).message, 500);
  }
}

export async function DELETE(req: Request) {
  try {
    const { uid } = (await req.json()) as { uid?: string };
    if (!uid) return fail("uidがありません");
    const me = await currentUser();
    if (!(await isAdmin(me))) return denied();
    if (me?.id === uid) return fail("自分のアカウントは消せません");
    const { error } = await admin().auth.admin.deleteUser(uid);
    if (error) return fail(error.message);
    return Response.json({ ok: true });
  } catch (e) {
    return fail((e as Error).message, 500);
  }
}
