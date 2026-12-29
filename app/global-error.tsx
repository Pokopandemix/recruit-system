"use client";
// 画面が真っ白にならないように：エラーの中身を出して、再読み込みできるようにする
// デプロイ直後の古い画面（読み込めない部品がある）は1回だけ自動で再読み込み
import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    const stale = /ChunkLoadError|Loading chunk|Failed to fetch dynamically|Importing a module script failed/i.test(`${error?.name} ${error?.message}`);
    try {
      if (stale && !sessionStorage.getItem("reloaded")) {
        sessionStorage.setItem("reloaded", "1");
        location.reload();
      }
    } catch {}
  }, [error]);
  return (
    <html lang="ja">
      <body style={{ fontFamily: "system-ui", padding: 24 }}>
        <p style={{ fontSize: 18, fontWeight: 600 }}>画面を表示できませんでした</p>
        <p style={{ fontSize: 13, color: "#888", wordBreak: "break-all" }}>{error?.message}</p>
        <button onClick={() => location.reload()} style={{ fontSize: 17, padding: "12px 20px", borderRadius: 12, border: 0, background: "#0a84ff", color: "#fff", marginTop: 12 }}>
          再読み込み
        </button>
        <button onClick={reset} style={{ fontSize: 15, padding: "12px 16px", marginLeft: 8 }}>
          もう一度
        </button>
      </body>
    </html>
  );
}
