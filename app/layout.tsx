import type { Metadata, Viewport } from "next";
import "./globals.css";
import { TabBar } from "@/components/ui";

export const metadata: Metadata = {
  title: "採用管理",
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
        <main className="mx-auto max-w-2xl px-4 pb-32 pt-3">{children}</main>
        <TabBar />
      </body>
    </html>
  );
}
