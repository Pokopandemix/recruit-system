import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "採用管理",
  description: "応募から入社後までを一元管理",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1, // 入力欄タップ時の自動ズームを防ぐ
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ja">
      <body className="min-h-screen bg-gray-50 text-gray-900 antialiased">
        <header className="sticky top-0 z-10 border-b bg-white/90 backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center justify-between px-3 py-2">
            <span className="text-base font-bold">Antrace</span>
            <nav className="flex gap-1 text-sm">
              <Link href="/entry" className="rounded-lg px-3 py-1.5 hover:bg-gray-100">
                応募管理
              </Link>
              <Link href="/" className="rounded-lg px-3 py-1.5 hover:bg-gray-100">
                採用管理
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-3xl px-3 py-3">{children}</main>
      </body>
    </html>
  );
}
