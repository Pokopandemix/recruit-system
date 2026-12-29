"use client";
import { useEffect } from "react";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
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
    <div style={{ padding: 24 }}>
      <p style={{ fontSize: 18, fontWeight: 600 }}>画面を表示できませんでした</p>
      <p style={{ fontSize: 13, color: "#888", wordBreak: "break-all" }}>{error?.message}</p>
      <button onClick={() => location.reload()} className="btn-primary mt-3 px-5 py-2.5">
        再読み込み
      </button>
      <button onClick={reset} className="ml-2 px-4 py-2.5 text-accent">
        もう一度
      </button>
    </div>
  );
}
