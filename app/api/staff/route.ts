import { currentUser, isAdmin } from "@/lib/admin";
import { supabase } from "@/lib/supabase";
import { loadStaff, saveStaff } from "@/lib/staff-server";
import { normName } from "@/lib/staff";

export const runtime = "nodejs";

const fail = (msg: string, status = 400) => Response.json({ error: msg }, { status });

// スタッフ一覧。?names=1 で、今入っているOB者・クロ面者の名前（人数つき）も返す（名前の整理用）
export async function GET(req: Request) {
  try {
    if (!(await currentUser())) return fail("ログインしてください", 401);
    const list = await loadStaff();
    if (!new URL(req.url).searchParams.get("names")) return Response.json({ list });
    const count = new Map<string, number>();
    for (let p = 0; ; p++) {
      const { data, error } = await supabase.from("applicants").select("ob_person,close_person").range(p * 1000, p * 1000 + 999);
      if (error) return fail(error.message, 500);
      for (const r of data ?? []) for (const n of [r.ob_person, r.close_person]) if (normName(n)) count.set(n!.trim(), (count.get(n!.trim()) ?? 0) + 1);
      if ((data ?? []).length < 1000) break;
    }
    const names = [...count].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n);
    return Response.json({ list, names });
  } catch (e) {
    return fail((e as Error).message, 500);
  }
}

// { action: "add", name } だれでも（OB者のボタンの「＋追加」）
// { action: "alias", name, alias }・{ action: "unalias", name, alias }・{ action: "remove", name }・{ action: "rename", name, to } は管理者だけ
export async function POST(req: Request) {
  try {
    const me = await currentUser();
    if (!me) return fail("ログインしてください", 401);
    const b = (await req.json()) as { action?: string; name?: string; alias?: string; to?: string };
    const name = (b.name ?? "").trim();
    if (!normName(name)) return fail("名前を入れてください");
    const list = await loadStaff();
    const at = list.findIndex((s) => normName(s.name) === normName(name));
    if (b.action === "add") {
      // 表記ゆれとして登録済みの名前なら、その人のまま
      if (at < 0 && !list.some((s) => s.aliases.some((a) => normName(a) === normName(name)))) list.push({ name, aliases: [] });
      return Response.json({ list: await saveStaff(list) });
    }
    if (!(await isAdmin(me))) return fail("管理者だけが使えます", 403);
    if (at < 0) return fail("スタッフ一覧にない名前です");
    if (b.action === "alias") {
      const alias = (b.alias ?? "").trim();
      if (!normName(alias)) return fail("まとめる名前を入れてください");
      // ほかの人の表記ゆれ・スタッフとして登録されていたら、そちらから外してまとめる
      for (const s of list) s.aliases = s.aliases.filter((a) => normName(a) !== normName(alias));
      const other = list.findIndex((s, i) => i !== at && normName(s.name) === normName(alias));
      if (other >= 0) {
        list[at].aliases.push(...list[other].aliases);
        list.splice(other, 1);
      }
      list[list.findIndex((s) => normName(s.name) === normName(name))].aliases.push(alias);
    } else if (b.action === "unalias") list[at].aliases = list[at].aliases.filter((a) => normName(a) !== normName(b.alias));
    else if (b.action === "remove") list.splice(at, 1);
    else if (b.action === "rename") {
      const to = (b.to ?? "").trim();
      if (!normName(to)) return fail("新しい名前を入れてください");
      list[at] = { name: to, aliases: [...list[at].aliases, list[at].name] };
    } else return fail("actionが不正です");
    return Response.json({ list: await saveStaff(list) });
  } catch (e) {
    return fail((e as Error).message, 500);
  }
}
