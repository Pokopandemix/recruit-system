import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// アカウント管理用（サーバーだけ）。VercelのSUPABASE_SERVICE_ROLE_KEYが必要
export function admin() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("VercelにSUPABASE_SERVICE_ROLE_KEYが設定されていません");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// 今ログインしている人
export async function currentUser() {
  const store = cookies();
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => store.getAll(), setAll: () => {} },
  });
  const { data } = await sb.auth.getUser();
  return data.user;
}

// 管理者＝最初に作ったアカウント（または app_metadata.role が admin の人）。アカウント管理はこの人だけ
export async function isAdmin(user: { id: string; app_metadata?: Record<string, unknown> } | null | undefined) {
  if (!user) return false;
  if (user.app_metadata?.role === "admin") return true;
  if (user.app_metadata?.role === "leader") return false;
  const { data } = await admin().auth.admin.listUsers({ page: 1, perPage: 1000 });
  const first = [...(data?.users ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  return first?.id === user.id;
}
