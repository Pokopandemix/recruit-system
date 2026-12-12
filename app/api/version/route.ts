// どの版が本番で動いているか（コミットの番号だけ。ログイン不要）
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ commit: (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7), env: process.env.VERCEL_ENV ?? "" });
}
