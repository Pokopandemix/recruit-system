"use client";

import { DEMO, demoReset } from "@/lib/demo";

// デモ版の目印と、架空データを初期状態に戻すボタン
export default function DemoBar() {
  if (!DEMO) return null;
  return (
    <div className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-ios-orange/15 px-3 py-1.5 text-[12px] text-orange-700 dark:text-orange-300">
      <span>デモ版：架空のデータです。変更はこの端末にだけ保存されます</span>
      <button
        onClick={() => {
          if (!confirm("デモのデータを最初の状態に戻しますか？")) return;
          demoReset();
          location.reload();
        }}
        className="shrink-0 font-semibold underline"
      >
        リセット
      </button>
    </div>
  );
}
