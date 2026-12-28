import { admin, currentUser, isAdmin } from "@/lib/admin";
import { emailToId, idToEmail, idError, PW_MIN } from "@/lib/auth";
import { loadStaff, saveStaff } from "@/lib/staff-server";
import { namesOf } from "@/lib/staff";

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
        .map((u) => ({
          uid: u.id,
          id: emailToId(u.email),
          name: (u.user_metadata?.name as string) || emailToId(u.email),
          last: u.last_sign_in_at ?? null,
          leader: u.app_metadata?.role === "leader",
          admin: u.app_metadata?.role === "admin",
          staff: (u.app_metadata?.staff as string) ?? null,
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    });
  } catch (e) {
    return fail((e as Error).message, 500);
  }
}

export async function POST(req: Request) {
  try {
    if (!(await isAdmin(await currentUser()))) return denied();
    const body = (await req.json()) as { id?: string; password?: string; name?: string; bulk?: { name: string; id: string; password: string }[] };
    // リーダーをまとめて作る（名前・ID・パスワード）。同じIDがあればパスワードを変えてリーダーにする。スタッフ一覧にも名前を足す
    if (body.bulk) {
      const a = admin();
      const staff = await loadStaff();
      for (const r of body.bulk) if (r.name?.trim() && !staff.some((s) => s.name === r.name.trim())) staff.push({ name: r.name.trim(), aliases: [] });
      const saved = await saveStaff(staff);
      const { data } = await a.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const byEmail = new Map((data?.users ?? []).map((u) => [u.email, u]));
      const done: string[] = [], failed: string[] = [];
      for (const r of body.bulk) {
        const uid = (r.id ?? "").trim().toLowerCase();
        const name = (r.name ?? "").trim();
        const bad = idError(uid) ?? ((r.password ?? "").length < PW_MIN ? `パスワードは${PW_MIN}文字以上で` : null) ?? (!name ? "名前がありません" : null);
        if (bad) {
          failed.push(`${name || uid}：${bad}`);
          continue;
        }
        const app_metadata = { role: "leader", staff: name, staff_names: namesOf(saved, name) };
        const old = byEmail.get(idToEmail(uid));
        const { error } = old
          ? await a.auth.admin.updateUserById(old.id, { password: r.password, app_metadata: { ...(old.app_metadata ?? {}), ...app_metadata }, user_metadata: { ...(old.user_metadata ?? {}), name } })
          : await a.auth.admin.createUser({ email: idToEmail(uid), password: r.password, email_confirm: true, user_metadata: { name }, app_metadata });
        if (error) failed.push(`${name}：${error.message}`);
        else done.push(name);
      }
      return Response.json({ ok: true, done, failed });
    }
    const { id, password, name } = body;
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
    const { uid, password, leader, staff, admin: toAdmin } = (await req.json()) as { uid?: string; password?: string; leader?: boolean; staff?: string | null; admin?: boolean };
    if (!uid) return fail("uidがありません");
    // 管理者にする／外す（全員の編集・アカウント管理ができる）
    if (toAdmin !== undefined) {
      const a = admin();
      const { data: got, error: e1 } = await a.auth.admin.getUserById(uid);
      if (e1 || !got.user) return fail(e1?.message ?? "アカウントが見つかりません");
      const m = { ...(got.user.app_metadata ?? {}) } as Record<string, unknown>;
      if (toAdmin) {
        m.role = "admin";
        delete m.staff;
        delete m.staff_names;
      } else if (m.role === "admin") delete m.role;
      const { error } = await a.auth.admin.updateUserById(uid, { app_metadata: m });
      if (error) return fail(error.message);
      return Response.json({ ok: true });
    }
    // リーダーにする／外す・担当者名（スタッフ一覧の名前）
    if (leader !== undefined) {
      const me = await currentUser();
      if (me?.id === uid && leader) return fail("自分をリーダーにはできません（管理者がいなくなるため）");
      const a = admin();
      const { data: got, error: e1 } = await a.auth.admin.getUserById(uid);
      if (e1 || !got.user) return fail(e1?.message ?? "アカウントが見つかりません");
      const m = { ...(got.user.app_metadata ?? {}) } as Record<string, unknown>;
      if (leader) {
        if (!staff?.trim()) return fail("担当者名を選んでください");
        Object.assign(m, { role: "leader", staff: staff.trim(), staff_names: namesOf(await loadStaff(), staff) });
      } else {
        if (m.role === "leader") delete m.role;
        delete m.staff;
        delete m.staff_names;
      }
      const { error } = await a.auth.admin.updateUserById(uid, { app_metadata: m });
      if (error) return fail(error.message);
      return Response.json({ ok: true });
    }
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
