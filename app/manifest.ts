import type { MetadataRoute } from "next";

// ホーム画面に追加したとき（通知にはこれが必要）
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "採用管理",
    short_name: "採用管理",
    start_url: "/entry",
    display: "standalone",
    background_color: "#f2f2f7",
    theme_color: "#f2f2f7",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
