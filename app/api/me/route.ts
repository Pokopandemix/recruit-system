import { currentUser, isAdmin } from "@/lib/admin";

export const runtime = "nodejs";

// ログイン中の人が管理者か（アカウントのボタンを出すかどうか）
export async function GET() {
  try {
    return Response.json({ admin: await isAdmin(await currentUser()) });
  } catch {
    return Response.json({ admin: false });
  }
}
