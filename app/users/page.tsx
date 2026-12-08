"use client";

import { useCallback, useEffect, useState } from "react";
import { Busy, PageHeader } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { PW_MIN } from "@/lib/auth";

type U = { uid: string; id: string; name: string; last: string | null };
const input = "w-full rounded-xl bg-fill/[0.12] px-3 py-2 text-[16px] outline-none placeholder:text-label3";

export default function UsersPage() {
  const [users, setUsers] = useState<U[] | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [self, setSelf] = useState<{ id: string; name: string; admin: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [f, setF] = useState({ name: "", id: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const m = await fetch("/api/me").then((r) => r.json()).catch(() => null);
    if (m && !m.error) setSelf(m);
    if (!m?.admin) return; // 一覧は管理者だけ
    const r = await fetch("/api/users");
    const j = await r.json();
    if (!r.ok) return setErr(j.error);
    setUsers(j.users);
    setMe(j.me);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function call(method: string, body: object, ok: string) {
    setBusy(true);
    setErr(null);
    setMsg(null);
    const r = await fetch("/api/users", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(j.error ?? "失敗しました"), false;
    setMsg(ok);
    load();
    return true;
  }

  return (
    <div className="space-y-5">
      <PageHeader title="アカウント" back={{ href: "/entry", label: "戻る" }} />

      {err && <p className="rounded-2xl bg-ios-red/10 px-4 py-2.5 text-[14px] text-ios-red">{err}</p>}
      {msg && <p className="rounded-2xl bg-ios-green/10 px-4 py-2.5 text-[14px] text-ios-green">{msg}</p>}

      {/* 自分 */}
      <section className="card flex items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-medium">
            {self?.name ?? "…"}
            {self?.admin && <span className="ml-1.5 text-[12px] font-semibold text-accent">管理者</span>}
          </p>
          <p className="truncate text-[12px] text-label2">ID: {self?.id ?? ""}</p>
        </div>
        <button
          disabled={busy}
          onClick={async () => {
            const pw = prompt(`新しいパスワード（${PW_MIN}文字以上）`);
            if (!pw) return;
            setBusy(true);
            const r = await fetch("/api/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
            const j = await r.json().catch(() => ({}));
            setBusy(false);
            if (r.ok) setMsg("パスワードを変えました");
            else setErr(j.error ?? "失敗しました");
          }}
          className="press rounded-full bg-fill/[0.12] px-3 py-1.5 text-[13px] font-semibold text-accent"
        >
          パス変更
        </button>
      </section>

      {self?.admin && (
      <>
      <section>
        <h2 className="mb-1.5 px-1 text-[13px] font-semibold text-label2">ログインできる人</h2>
        <ul className="card">
          {!users && <li className="px-4 py-3 text-label3">読み込み中…</li>}
          {users?.map((u) => (
            <li key={u.uid} className="row flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[16px] font-medium">
                  {u.name}
                  {u.uid === me && <span className="ml-1.5 text-[12px] font-semibold text-accent">自分</span>}
                </p>
                <p className="truncate text-[12px] text-label2">
                  ID: {u.id}
                  {u.last && ` · 最終ログイン ${new Date(u.last).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
                </p>
              </div>
              <button
                disabled={busy}
                onClick={() => {
                  const pw = prompt(`${u.name} の新しいパスワード（${PW_MIN}文字以上）`);
                  if (pw) call("PATCH", { uid: u.uid, password: pw }, `${u.name} のパスワードを変えました`);
                }}
                className="press rounded-full bg-fill/[0.12] px-3 py-1.5 text-[13px] font-semibold text-accent"
              >
                パス変更
              </button>
              {u.uid !== me && (
                <button
                  disabled={busy}
                  onClick={() => confirm(`${u.name} のアカウントを削除しますか？`) && call("DELETE", { uid: u.uid }, `${u.name} を削除しました`)}
                  className="press rounded-full bg-fill/[0.12] px-3 py-1.5 text-[13px] font-semibold text-ios-red"
                >
                  削除
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-2 p-4">
        <h2 className="text-[15px] font-semibold">アカウントを追加</h2>
        <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="名前（例：中村）" className={input} />
        <input
          value={f.id}
          onChange={(e) => setF({ ...f, id: e.target.value })}
          placeholder="ID（記号もOK。例：nakamura）"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={input}
        />
        <input value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder={`パスワード（${PW_MIN}文字以上）`} autoComplete="new-password" className={input} />
        <button
          disabled={busy || !f.id || !f.password}
          onClick={async () => {
            setAdding(true);
            if (await call("POST", f, `${f.name || f.id} を追加しました（ID: ${f.id.trim().toLowerCase()}）`)) setF({ name: "", id: "", password: "" });
            setAdding(false);
          }}
          aria-busy={adding}
          className="btn-primary w-full py-2.5 disabled:opacity-50"
        >
          <Busy busy={adding}>追加</Busy>
        </button>
      </section>
      </>
      )}

      <button
        onClick={async () => {
          await supabase.auth.signOut();
          window.location.href = "/login";
        }}
        className="press w-full rounded-2xl bg-fill/[0.12] py-3 text-[16px] font-semibold text-ios-red"
      >
        ログアウト
      </button>
    </div>
  );
}
