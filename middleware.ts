import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// ログインしていない人は、画面はログインページへ、APIは401
const OPEN = ["/login", "/api/auth/setup", "/api/push/due", "/api/tt-results", "/api/report/auto", "/api/push-sheets/auto", "/api/report/check", "/api/version"]; // report/check は中でログインか確認用トークンを確認。 push/due・tt-results はGASからトークン付きで呼ばれる。report/auto はVercel Cron（中で確認）

export async function middleware(req: NextRequest) {
  // デモ版：ID・パス1つだけのログイン（データはブラウザの中だけ）
  if (process.env.NEXT_PUBLIC_DEMO === "1" || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const p = req.nextUrl.pathname;
    const ok = req.cookies.get("demo_auth")?.value === "1";
    if (p === "/api/demo-login") return NextResponse.next();
    if (p === "/login") return ok ? NextResponse.redirect(new URL("/entry", req.url)) : NextResponse.next();
    if (!ok) return p.startsWith("/api/") ? NextResponse.json({ error: "ログインしてください" }, { status: 401 }) : NextResponse.redirect(new URL("/login", req.url));
    return NextResponse.next();
  }
  let res = NextResponse.next({ request: req });
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const path = req.nextUrl.pathname;
  const api = path.startsWith("/api/");
  // APIはサーバーの鍵でデータを触るので、ログインを厳密に確認（getUser）。画面は速さ優先でクッキーを確認
  const user = api ? (await sb.auth.getUser()).data.user : (await sb.auth.getSession()).data.session?.user;

  if (OPEN.includes(path)) {
    if (user && path === "/login") return NextResponse.redirect(new URL("/entry", req.url));
    return res;
  }
  if (!user) {
    if (api) return NextResponse.json({ error: "ログインしてください" }, { status: 401 });
    return NextResponse.redirect(new URL("/login", req.url));
  }
  return res;
}

export const config = {
  // 画像・アイコン・通知用のファイルなどは誰でも読める
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|icon-192.png|icon-512.png|manifest.webmanifest|sw.js).*)"],
};
