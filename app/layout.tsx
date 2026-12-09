import type { Metadata, Viewport } from "next";
import "./globals.css";
import { TabBar } from "@/components/ui";
import DemoBar from "@/components/DemoBar";
import { DEMO } from "@/lib/demo";

export const metadata: Metadata = {
  title: DEMO ? "採用管理（デモ）" : "採用管理",
  description: "応募から入社後までを一元管理",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "採用管理" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1, // 入力欄タップ時の自動ズームを防ぐ
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f2f7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body className="min-h-screen antialiased">
        {/* 時計・電池の帯を無地で塗る。iPhone（iOS 26）は上端に固定の帯がないと、その下に来た文字やボタンを自動でぼかすため */}
        <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-30 h-[env(safe-area-inset-top)] bg-bg" />
        <main className="mx-auto max-w-2xl px-4 pb-32 pt-3">
          <DemoBar />
          {children}
        </main>
        <TabBar />
      </body>
    </html>
  );
}
