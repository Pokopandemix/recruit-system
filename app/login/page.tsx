"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { idToEmail, normId, PW_MIN } from "@/lib/auth";
import { Busy, useDone } from "@/components/ui";

const input = "w-full rounded-xl bg-fill/[0.12] px-3 py-2.5 text-[16px] outline-none placeholder:text-label3";

export default function LoginPage() {
  const [id, setId] = useState("");
  const [pw, setPw] = useState("");
  const [name, setName] = useState("");
  const [setup, setSetup] = useState(false); // アカウントが1つもない＝最初の1人を作る
  const [busy, setBusy] = useState(false);
  const [done, flash] = useDone();
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/setup")
      .then((r) => r.json())
      .then((j) => {
        setSetup(!!j.needed);
        if (j.error) setErr(j.error);
      })
      .catch(() => {});
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (setup) {
        const r = await fetch("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, password: pw, name }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "作成できませんでした");
      }
      let { error } = await supabase.auth.signInWithPassword({ email: idToEmail(id), password: pw });
      // 以前の作り方（@入りのIDをそのままメールとして保存）のアカウントにも入れるように
      if (error && id.includes("@")) ({ error } = await supabase.auth.signInWithPassword({ email: normId(id), password: pw }));
      if (error) throw new Error(/invalid/i.test(error.message) ? "IDかパスワードが違います" : error.message);
      setBusy(false);
      await flash(); // ✓を見せてから入る
      window.location.href = "/entry";
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-[80vh] flex-col items-center justify-center">
      <form onSubmit={submit} method="post" action="/login" className="card w-full max-w-sm space-y-3 p-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" className="mx-auto h-16 w-16 rounded-2xl" />
        <h1 className="text-center text-[22px] font-bold">{setup ? "最初のアカウントを作成" : "ログイン"}</h1>
        {setup && <p className="text-center text-[13px] text-label2">あなたのIDとパスワードを決めてください。ほかの人のアカウントは、ログイン後に追加できます。</p>}
        {setup && <input value={name} onChange={(e) => setName(e.target.value)} placeholder="名前（例：栗原）" className={input} />}
        <input
          value={id}
          onChange={(e) => setId(e.target.value)}
          placeholder="ID"
          name="username"
          id="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={input}
        />
        <input
          type="password"
          name="password"
          id="password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          placeholder={setup ? `パスワード（${PW_MIN}文字以上）` : "パスワード"}
          autoComplete={setup ? "new-password" : "current-password"}
          className={input}
        />
        {err && <p className="text-[13px] text-ios-red">{err}</p>}
        <button disabled={busy || done || !id || !pw} aria-busy={busy || done} className="btn-primary w-full py-2.5 text-[16px] disabled:opacity-50">
          <Busy busy={busy} done={done}>
            {setup ? "作成してログイン" : "ログイン"}
          </Busy>
        </button>
      </form>
    </div>
  );
}
