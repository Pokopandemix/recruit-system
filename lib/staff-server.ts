// スタッフ一覧の読み書き（サーバーだけ）。変えたらリーダーのアカウントの名前一覧も合わせる
import { supabase } from "@/lib/supabase";
import { admin } from "@/lib/admin";
import { namesOf, normName, type Staff } from "@/lib/staff";

export async function loadStaff(): Promise<Staff[]> {
  const { data, error } = await supabase.from("report_settings").select("value").eq("key", "staff").maybeSingle();
  if (error) throw new Error(error.message);
  const list = ((data?.value as { list?: Staff[] } | null)?.list ?? []) as Staff[];
  return list.map((s) => ({ name: s.name, aliases: s.aliases ?? [] }));
}

export async function saveStaff(list: Staff[]) {
  const clean = list
    .filter((s) => normName(s.name))
    .map((s) => ({ name: s.name.trim(), aliases: [...new Set(s.aliases.map((a) => a.trim()).filter((a) => a && normName(a) !== normName(s.name)))] }));
  const { error } = await supabase.from("report_settings").upsert({ key: "staff", value: { list: clean } }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  await syncLeaders(clean);
  return clean;
}

// リーダーのアカウントに「自分の名前と表記ゆれ」を入れる（データベースの編集の確認に使う）
export async function syncLeaders(list?: Staff[]) {
  const staff = list ?? (await loadStaff());
  const a = admin();
  const { data } = await a.auth.admin.listUsers({ page: 1, perPage: 1000 });
  for (const u of data?.users ?? []) {
    const m = (u.app_metadata ?? {}) as Record<string, unknown>;
    if (m.role !== "leader") continue;
    const names = namesOf(staff, m.staff as string);
    if (JSON.stringify(names) === JSON.stringify(m.staff_names)) continue;
    await a.auth.admin.updateUserById(u.id, { app_metadata: { ...m, staff_names: names } });
  }
}
