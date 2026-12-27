import { admin, currentUser, isAdmin } from "@/lib/admin";
import { emailToId, PW_MIN } from "@/lib/auth";

export const runtime = "nodejs";

// ログイン中の自分の情報（管理者かどうかも）
export async function GET() {
  try {
    const me = await currentUser();
    if (!me) return Response.json({ error: "ログインしてください" }, { status: 401 });
    return Response.json({
      uid: me.id,
      id: emailToId(me.email),
      name: (me.user_metadata?.name as string) || emailToId(me.email),
      admin: await isAdmin(me),
      leader: me.app_metadata?.role === "leader",
      staff: (me.app_metadata?.staff as string) ?? null,
      staff_names: (me.app_metadata?.staff_names as string[]) ?? [],
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}

// 自分のパスワード変更（だれでも）
export async function PATCH(req: Request) {
  try {
    const me = await currentUser();
    if (!me) return Response.json({ error: "ログインしてください" }, { status: 401 });
    const { password } = (await req.json()) as { password?: string };
    if ((password ?? "").length < PW_MIN) return Response.json({ error: `パスワードは${PW_MIN}文字以上で` }, { status: 400 });
    const { error } = await admin().auth.admin.updateUserById(me.id, { password });
    if (error) return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
