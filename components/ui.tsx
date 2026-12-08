"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";

// ===== アイコン（SF Symbols 風の線画） =====
const I = ({ d, className = "h-5 w-5" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <path d={d} />
  </svg>
);
export const Icon = {
  chevron: (c?: string) => <I d="M9 5l7 7-7 7" className={c ?? "h-4 w-4"} />,
  back: (c?: string) => <I d="M15 5l-7 7 7 7" className={c} />,
  search: (c?: string) => <I d="M11 18a7 7 0 100-14 7 7 0 000 14zm9 3l-4.3-4.3" className={c ?? "h-4 w-4"} />,
  camera: (c?: string) => <I d="M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 100-8 4 4 0 000 8z" className={c ?? "h-4 w-4"} />,
  doc: (c?: string) => <I d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5" className={c ?? "h-4 w-4"} />,
  calendar: (c?: string) =><I d="M4 6h16v14H4zM4 10h16M8 3v4m8-4v4" className={c ?? "h-4 w-4"} />,
  plus: (c?: string) => <I d="M12 5v14M5 12h14" className={c ?? "h-4 w-4"} />,
  tray: (c?: string) => <I d="M4 13l2-8h12l2 8M4 13v6h16v-6M4 13h5l1 2h4l1-2h5" className={c} />,
  people: (c?: string) => <I d="M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 010 7.5M22 21c0-3-1.5-5-4-5.7" className={c} />,
  phone: (c?: string) => <I d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z" className={c} />,
  ob: (c?: string) => <I d="M8 8a3 3 0 100-6 3 3 0 000 6zM16 8a3 3 0 100-6 3 3 0 000 6zM2 20c0-3.5 2.5-6 6-6 1.6 0 3 .5 4 1.4 1-.9 2.4-1.4 4-1.4 3.5 0 6 2.5 6 6" className={c} />,
  bell: (c?: string) => <I d="M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4" className={c} />,
  check: (c?: string) => <I d="M5 12l5 5 9-10" className={c} />,
  xmark: (c?: string) => <I d="M6 6l12 12M18 6L6 18" className={c} />,
  pause: (c?: string) => <I d="M9 5v14M15 5v14" className={c} />,
  warn: (c?: string) => <I d="M12 4l9 16H3zM12 10v4m0 3v.01" className={c} />,
  person: (c?: string) => <I d="M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.5-6.5 8-6.5s8 2.5 8 6.5" className={c ?? "h-4 w-4"} />,
  trash: (c?: string) => <I d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" className={c} />,
};

// ===== 下に浮かぶタブバー =====
// ===== 読み込み中・完了（iOS風） =====
// くるくる（8本線）
export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`animate-ios-spin ${className}`} aria-label="読み込み中" role="img">
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x="10.9" y="2" width="2.2" height="6" rx="1.1" fill="currentColor" opacity={0.2 + (0.8 * i) / 7} transform={`rotate(${i * 45} 12 12)`} />
      ))}
    </svg>
  );
}
// チェック（ポンと出て線が描かれる）
export function CheckMark({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" className={`animate-pop ${className}`} aria-label="完了" role="img">
      <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} className="animate-draw" />
    </svg>
  );
}
// ボタンの中身：通常→くるくる→✓。幅は変わらない（文字は透明にして場所を取っておく）
export function Busy({ busy, done, col, children }: { busy?: boolean; done?: boolean; col?: boolean; children: ReactNode }) {
  const st = busy ? 1 : done ? 2 : 0;
  return (
    <span className="inline-grid place-items-center [&>*]:col-start-1 [&>*]:row-start-1">
      <span className={`inline-flex items-center ${col ? "flex-col gap-0.5" : "gap-1"} transition-opacity duration-150 ${st ? "opacity-0" : ""}`}>{children}</span>
      {st === 1 && <Spinner className="h-[1.15em] w-[1.15em]" />}
      {st === 2 && <CheckMark className="h-[1.25em] w-[1.25em]" />}
    </span>
  );
}
// 成功時に✓を少し見せる。await flash() で✓が見えるまで待ってから閉じる/移動する
export function useDone(ms = 1400) {
  const [done, setDone] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(t.current), []);
  const flash = useCallback(() => {
    setDone(true);
    clearTimeout(t.current);
    t.current = setTimeout(() => setDone(false), ms);
    return new Promise<void>((r) => setTimeout(r, 600));
  }, [ms]);
  return [done, flash] as const;
}

export function TabBar() {
  const path = usePathname();
  // 下へスクロール中は隠して内容にかぶらないように。上へ戻すか一番下まで来たら出す
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const atBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 4;
      if (atBottom || y < 40) setHidden(false);
      else if (y > last + 6) setHidden(true);
      else if (y < last - 6) setHidden(false);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    // iPhoneのSafariは、これが無いと押した瞬間の見た目(:active)が出ない
    const noop = () => {};
    document.body.addEventListener("touchstart", noop, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.body.removeEventListener("touchstart", noop);
    };
  }, []);
  useEffect(() => setHidden(false), [path]);
  // 対応中：時節の時刻（10分前から）になった人の数
  const [due, setDue] = useState(0);
  useEffect(() => {
    const load = () =>
      supabase
        .from("applicants")
        .select("id", { count: "exact", head: true })
        .eq("in_call", true)
        .eq("active", true)
        .or("pass_first.is.null,pass_first.eq.false") // 一覧と同じ条件
        .lte("next_call_at", new Date(Date.now() + 10 * 60000).toISOString())
        .then(({ count }) => setDue(count ?? 0));
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [path]);
  const tabs = [
    { href: "/entry", label: "応募管理", icon: Icon.tray, on: path.startsWith("/entry") },
    { href: "/calls", label: "対応中", icon: Icon.phone, on: path.startsWith("/calls"), badge: due },
    { href: "/ob", label: "OB", icon: Icon.ob, on: path.startsWith("/ob") },
    { href: "/applicants", label: "採用管理", icon: Icon.people, on: !/^\/(entry|calls|ob)/.test(path) },
  ];
  if (path === "/login") return null; // ログイン画面ではタブを出さない
  return (
    <nav
      className={`pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-all duration-500 ease-spring ${
        hidden ? "translate-y-[140%] opacity-0" : ""
      }`}
    >
      <div className="glass pointer-events-auto flex gap-1 rounded-full p-1">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className={`press flex relative min-w-[4.6rem] flex-col items-center rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors duration-300 ${
              t.on ? "bg-fill/[0.16] text-accent" : "text-label2"
            }`}
          >
            {t.icon("h-[22px] w-[22px]")}
            {t.label}
            {"badge" in t && t.badge ? (
              <span className="absolute right-3 top-0.5 min-w-[18px] rounded-full bg-ios-red px-1 text-center text-[11px] font-semibold leading-[18px] text-white">
                {t.badge}
              </span>
            ) : null}
          </Link>
        ))}
      </div>
    </nav>
  );
}

// ===== 大きいタイトル（スクロールで上のガラスバーに縮む） =====
export function PageHeader({ title, back, right }: { title: string; back?: { href: string; label: string }; right?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [small, setSmall] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setSmall(!e.isIntersecting), { rootMargin: "-8px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // ひとつの箱にまとめる（ページ側の space-y の余白が中の行ごとに付いて、タブごとに高さがずれるのを防ぐ）
  return (
    <div>
      <div
        // 隠れている間は「すりガラス」自体を外す（iPhoneのSafariは透明でもぼかしが残ってしまうため）
        className={`fixed inset-x-0 top-0 z-20 flex h-[calc(3rem+env(safe-area-inset-top))] items-center justify-center rounded-none border-x-0 border-t-0 px-4 pt-[env(safe-area-inset-top)] transition-[opacity,visibility] duration-300 ${
          small ? "glass visible opacity-100" : "pointer-events-none invisible opacity-0"
        }`}
      >
        <span className="truncate text-[17px] font-semibold">{title}</span>
      </div>
      <div className="flex min-h-9 items-center gap-2 pt-[calc(env(safe-area-inset-top)+0.5rem)]">
        {back && (
          <Link href={back.href} className="press -ml-1 flex items-center text-[17px] text-accent">
            {Icon.back("h-6 w-6")}
            {back.label}
          </Link>
        )}
        <div className="ml-auto flex items-center gap-2">
          {right}
          {/* どのタブでも右上にアカウント */}
          {!back && (
            <Link href="/users" className="btn-glass h-8 w-8 p-0" aria-label="アカウント">
              {Icon.person()}
            </Link>
          )}
        </div>
      </div>
      <h1 ref={ref} className="truncate pb-1 text-[32px] font-bold leading-tight tracking-tight">
        {title}
      </h1>
    </div>
  );
}

// ===== 上に出る小さい通知 =====
export function useToast() {
  const [msg, setMsg] = useState<{ text: string; key: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const show = (text: string) => {
    clearTimeout(timer.current);
    setMsg({ text, key: Date.now() });
    timer.current = setTimeout(() => setMsg(null), 1600);
  };
  const node = msg ? (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center pt-[calc(env(safe-area-inset-top)+0.75rem)]">
      <div key={msg.key} className="glass animate-fade-up rounded-full px-4 py-2 text-[14px] font-medium">
        {msg.text}
      </div>
    </div>
  ) : null;
  return { show, node };
}

// ===== 「元に戻す」付きの通知（下のタブの上に出る） =====
export function useUndo() {
  const [msg, setMsg] = useState<{ text: string; undo: () => void; key: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const show = (text: string, undo: () => void) => {
    clearTimeout(timer.current);
    setMsg({ text, undo, key: Date.now() });
    timer.current = setTimeout(() => setMsg(null), 5000);
  };
  const node = msg ? (
    <div className="fixed inset-x-0 z-50 flex justify-center px-4" style={{ bottom: "calc(env(safe-area-inset-bottom) + 6.5rem)" }}>
      <div key={msg.key} className="glass animate-fade-up flex items-center gap-4 rounded-full py-2 pl-4 pr-2 text-[14px] font-medium">
        {msg.text}
        <button
          onClick={() => {
            clearTimeout(timer.current);
            setMsg(null);
            msg.undo();
          }}
          className="press rounded-full bg-fill/[0.12] px-3 py-1 font-semibold text-accent"
        >
          元に戻す
        </button>
      </div>
    </div>
  ) : null;
  return { show, node };
}

// ===== 下からせり上がる選択シート =====
export type SheetAction = { label: string; onClick: () => void; tone?: "red" | "orange" | "default" };
export function Sheet({ open, title, actions, onClose }: { open: boolean; title?: string; actions: SheetAction[]; onClose: () => void }) {
  if (!open) return null;
  const tone = { red: "text-ios-red", orange: "text-ios-orange", default: "text-accent" };
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <button aria-label="閉じる" onClick={onClose} className="animate-fade-in absolute inset-0 bg-black/30" />
      <div className="animate-sheet-up relative w-full max-w-md space-y-2">
        <div className="glass overflow-hidden rounded-2.5xl">
          {title && <p className="px-4 py-3 text-center text-[13px] text-label2">{title}</p>}
          {actions.map((a) => (
            <button
              key={a.label}
              onClick={() => {
                a.onClick();
                onClose();
              }}
              className={`row block w-full py-3.5 text-[17px] hl ${tone[a.tone ?? "default"]}`}
            >
              {a.label}
            </button>
          ))}
        </div>
        <button onClick={onClose} className="glass press w-full rounded-2.5xl py-3.5 text-[17px] font-semibold text-accent">
          キャンセル
        </button>
      </div>
    </div>
  );
}

// ===== 折りたたみセクション（なめらかに開閉） =====
export function Collapsible({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section>
      <button onClick={onToggle} className="flex w-full items-center justify-between px-4 pb-1.5 text-left">
        <span className="text-[13px] font-medium uppercase text-label2">{title}</span>
        <span className={`text-label3 transition-transform duration-300 ease-spring ${open ? "rotate-90" : ""}`}>{Icon.chevron()}</span>
      </button>
      <div className={`grid transition-[grid-template-rows] duration-300 ease-spring ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="overflow-hidden">{children}</div>
      </div>
    </section>
  );
}

// 名前の右に（年齢）と性別マーク（女=赤 ♀ / 男=青 ♂）
export function AgeGender({ age, gender }: { age?: string | null; gender?: string | null }) {
  const g = /女/.test(gender ?? "") ? "f" : /男/.test(gender ?? "") ? "m" : null;
  if (!age && !g) return null;
  return (
    <span className="ml-1 inline-flex items-center gap-1 align-[1px] font-normal">
      {age && <span className="text-[13px] text-label2">({age})</span>}
      {g && (
        // トイレ表示のような人型（頭の丸＋三角。男=青の逆三角、女=赤の三角）
        <svg
          viewBox="0 0 12 18"
          className={`h-[16px] w-[11px] ${g === "f" ? "text-[#e5323b]" : "text-[#0a93e8]"}`}
          role="img"
          aria-label={g === "f" ? "女性" : "男性"}
        >
          <circle cx="6" cy="3.2" r="3" fill="currentColor" />
          <path
            d={g === "f" ? "M6 8.2 L10.8 16.8 L1.2 16.8 Z" : "M1.2 7.9 L10.8 7.9 L6 16.6 Z"}
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  );
}

// どちらの会社の応募か（Antrace=赤 / universe=青）。会社名が空なら媒体や予定のタイトルから判断
type CoSrc = { company?: string | null; source?: string | null; job_title?: string | null; desired_job?: string | null };
export function coOf(a: CoSrc, title?: string | null): "Antrace" | "universe" {
  const c = a.company?.trim() ?? "";
  if (/universe/i.test(c)) return "universe";
  if (/antrace/i.test(c)) return "Antrace";
  if (/universe/i.test([a.source, a.job_title, a.desired_job, title].join(" "))) return "universe";
  return "Antrace";
}
export function Co({ a, title, className = "ml-1.5" }: { a: CoSrc; title?: string | null; className?: string }) {
  const co = coOf(a, title);
  const u = co === "universe";
  return (
    <span
      className={`${className} inline-flex items-center gap-[3px] rounded-[5px] px-1 py-px align-[2px] text-[10px] font-bold leading-[14px] ${
        u ? "bg-[#0a84ff]/12 text-[#0a6fd6]" : "bg-[#e5323b]/12 text-[#d42a33]"
      }`}
    >
      <span className={`flex h-[11px] w-[11px] items-center justify-center rounded-[3px] text-[8px] leading-none text-white ${u ? "bg-[#0a84ff]" : "bg-[#e5323b]"}`}>
        {u ? "U" : "A"}
      </span>
      {co}
    </span>
  );
}
