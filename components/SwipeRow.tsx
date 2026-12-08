"use client";

import { useRef, useState, type ReactNode } from "react";

// 左にスライドすると右側にボタンが出る行（iPhoneのメールのアーカイブのような操作）
const W = 92;
export default function SwipeRow({
  children,
  onAction,
  label = "アーカイブ",
  color = "#ff9500",
  className = "",
  bg = "bg-surface",
}: {
  children: ReactNode;
  onAction: () => void;
  label?: string;
  color?: string;
  className?: string;
  bg?: string; // 行の背景（スライド中に下のボタンが透けないように）
}) {
  const [x, setX] = useState(0);
  const [drag, setDrag] = useState(false);
  const st = useRef<{ x: number; y: number; base: number; lock: "h" | "v" | null } | null>(null);
  const moved = useRef(false);
  const cur = useRef(0);

  const set = (v: number) => {
    cur.current = v;
    setX(v);
  };

  return (
    <li className={`relative overflow-hidden ${className}`}>
      <button
        onClick={() => {
          set(0);
          onAction();
        }}
        className="absolute inset-y-0 right-0 flex items-center justify-center text-[14px] font-semibold text-white"
        style={{ width: Math.max(W, -x), background: color }}
        aria-label={label}
        tabIndex={x ? 0 : -1}
      >
        {label}
      </button>
      <div
        className={`relative ${bg}`}
        style={{ transform: `translateX(${x}px)`, transition: drag ? "none" : "transform 0.3s cubic-bezier(0.32,0.72,0,1)", touchAction: "pan-y" }}
        onTouchStart={(e) => {
          const t = e.touches[0];
          st.current = { x: t.clientX, y: t.clientY, base: cur.current, lock: null };
          moved.current = false;
        }}
        onTouchMove={(e) => {
          const s = st.current;
          if (!s) return;
          const t = e.touches[0];
          const dx = t.clientX - s.x;
          const dy = t.clientY - s.y;
          if (!s.lock) {
            if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) s.lock = "h";
            else if (Math.abs(dy) > 8) s.lock = "v";
          }
          if (s.lock !== "h") return;
          moved.current = true;
          setDrag(true);
          set(Math.min(0, Math.max(-W * 2.2, s.base + dx)));
        }}
        onTouchEnd={() => {
          const s = st.current;
          st.current = null;
          setDrag(false);
          if (s?.lock !== "h") return;
          // 大きく引いたらそのまま実行、半分以上なら開いたまま、それ以外は戻す
          if (cur.current < -W * 1.8) {
            set(0);
            onAction();
          } else set(cur.current < -W / 2 ? -W : 0);
        }}
        onClickCapture={(e) => {
          // スライド直後や開いている時のタップは、行を開かずに閉じるだけ
          if (moved.current || cur.current !== 0) {
            e.preventDefault();
            e.stopPropagation();
            moved.current = false;
            set(0);
          }
        }}
      >
        {children}
      </div>
    </li>
  );
}
