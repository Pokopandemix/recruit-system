"use client";

import { useCallback, useEffect, useState } from "react";
import { Busy, PageHeader } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { PW_MIN } from "@/lib/auth";
import { normName, type Staff } from "@/lib/staff";

type U = { uid: string; id: string; name: string; last: string | null; leader: boolean; admin?: boolean; staff: string | null };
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
                {u.admin && <p className="truncate text-[12px] font-semibold text-accent">管理者（全員を編集できる）</p>}
                {u.leader && <p className="truncate text-[12px] font-semibold text-ios-orange">リーダー：{u.staff}（OB者が{u.staff}の人だけ編集）</p>}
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
                  onClick={() => {
                    if (u.leader) return void (confirm(`${u.name} をリーダーから外しますか？（全員を編集できるようになります）`) && call("PATCH", { uid: u.uid, leader: false }, `${u.name} をリーダーから外しました`));
                    const n = prompt(`${u.name} をリーダーにします。担当者名（スタッフ一覧の名前）を入れてください`, u.name)?.trim();
                    if (n) call("PATCH", { uid: u.uid, leader: true, staff: n }, `${u.name} をリーダー（${n}）にしました`);
                  }}
                  className="press rounded-full bg-fill/[0.12] px-3 py-1.5 text-[13px] font-semibold text-ios-orange"
                >
                  {u.leader ? "リーダー解除" : "リーダー"}
                </button>
              )}
              {u.uid !== me && (
                <button
                  disabled={busy}
                  onClick={() =>
                    confirm(u.admin ? `${u.name} を管理者から外しますか？` : `${u.name} を管理者にしますか？（全員の編集・アカウント管理ができます）`) &&
                    call("PATCH", { uid: u.uid, admin: !u.admin }, u.admin ? `${u.name} を管理者から外しました` : `${u.name} を管理者にしました`)
                  }
                  className="press rounded-full bg-fill/[0.12] px-3 py-1.5 text-[13px] font-semibold text-accent"
                >
                  {u.admin ? "管理者解除" : "管理者"}
                </button>
              )}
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
      <BulkLeaders onDone={load} />
      <StaffAdmin />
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

// スタッフ一覧（OB者・クロ面者のボタン）と、今入っている名前の整理（表記ゆれをまとめる）
function StaffAdmin() {
  const [list, setList] = useState<Staff[] | null>(null);
  const [names, setNames] = useState<{ name: string; n: number }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await fetch("/api/staff?names=1");
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setErr(j.error ?? "読めませんでした");
    setList(j.list);
    setNames(j.names);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const post = async (body: object) => {
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/staff", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(j.error ?? "失敗しました");
    setList(j.list);
  };
  // 一覧の名前・表記ゆれのどれにも当たらない名前（整理が必要）
  const known = new Set((list ?? []).flatMap((s) => [s.name, ...s.aliases].map(normName)));
  const loose = names.filter((x) => !known.has(normName(x.name)));
  const btn = "press rounded-full bg-fill/[0.12] px-3 py-1.5 text-[13px] font-semibold text-accent disabled:opacity-50";
  return (
    <>
      <section>
        <h2 className="mb-1.5 px-1 text-[13px] font-semibold text-label2">スタッフ一覧（OB者・クロ面者のボタン）</h2>
        {err && <p className="mb-1.5 rounded-2xl bg-ios-red/10 px-4 py-2.5 text-[14px] text-ios-red">{err}</p>}
        <ul className="card">
          {!list && <li className="px-4 py-3 text-label3">読み込み中…</li>}
          {list?.length === 0 && <li className="px-4 py-3 text-[14px] text-label2">まだいません。下の「名前の整理」から登録してください</li>}
          {list?.map((s) => (
            <li key={s.name} className="row space-y-1 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 truncate text-[16px] font-medium">{s.name}</p>
                <button disabled={busy} className={btn} onClick={() => { const to = prompt("正式な名前（今の名前は表記ゆれとして残します）", s.name)?.trim(); if (to && to !== s.name) post({ action: "rename", name: s.name, to }); }}>名前変更</button>
                <button disabled={busy} className={`${btn} text-ios-red`} onClick={() => confirm(`${s.name} を一覧から外しますか？（入っているデータは変わりません）`) && post({ action: "remove", name: s.name })}>外す</button>
              </div>
              {s.aliases.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {s.aliases.map((a) => (
                    <button key={a} disabled={busy} onClick={() => confirm(`「${a}」を${s.name}の表記ゆれから外しますか？`) && post({ action: "unalias", name: s.name, alias: a })} className="rounded-full bg-fill/[0.08] px-2 py-0.5 text-[12px] text-label2">
                      {a} ×
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
        <button disabled={busy} className={`${btn} mt-2`} onClick={() => { const n = prompt("追加する名前")?.trim(); if (n) post({ action: "add", name: n }); }}>＋スタッフを追加</button>
      </section>

      <section>
        <h2 className="mb-1.5 px-1 text-[13px] font-semibold text-label2">名前の整理（OB者・クロ面者に入っている名前で、一覧にないもの）</h2>
        <ul className="card">
          {loose.length === 0 && <li className="px-4 py-3 text-[14px] text-label2">{list ? "整理が必要な名前はありません" : "読み込み中…"}</li>}
          {loose.map((x) => (
            <li key={x.name} className="row flex items-center gap-2 px-4 py-2">
              <p className="min-w-0 flex-1 truncate text-[15px]">
                {x.name}
                <span className="ml-1.5 text-[12px] text-label3">{x.n}件</span>
              </p>
              <button disabled={busy} className={btn} onClick={() => post({ action: "add", name: x.name })}>スタッフにする</button>
              <select
                disabled={busy || !list?.length}
                value=""
                onChange={(e) => e.target.value && post({ action: "alias", name: e.target.value, alias: x.name })}
                className="max-w-[9rem] rounded-full bg-fill/[0.12] px-2 py-1.5 text-[13px] font-semibold text-accent"
              >
                <option value="">同じ人にまとめる…</option>
                {list?.map((s) => (
                  <option key={s.name} value={s.name}>{s.name}</option>
                ))}
              </select>
            </li>
          ))}
        </ul>
        <p className="mt-1 px-1 text-[12px] text-label3">まとめても入っているデータは書き換えません（リーダーの編集範囲とボタン表示だけ同じ人として扱います）</p>
      </section>
    </>
  );
}

// リーダーをまとめて追加：「名前,ID,パスワード」を1行に1人ずつ貼る
function BulkLeaders({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const rows = text
    .split(/\r?\n/)
    .map((l) => l.split(/[,，\t]/).map((x) => x.trim()))
    .filter((r) => r.length >= 3 && r[0] && r[0] !== "名前");
  return (
    <section className="card space-y-2 p-4">
      <h2 className="text-[15px] font-semibold">リーダーをまとめて追加</h2>
      <p className="text-[12px] text-label2">「名前,ID,パスワード」を1行に1人ずつ貼ってください。同じIDがあれば、パスワードを変えてリーダーにします</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder={"山田太郎,yamada,パスワード（8文字以上）"} className={`${input} font-mono text-[13px]`} />
      {msg && <p className="whitespace-pre-wrap text-[13px] text-label2">{msg}</p>}
      <button
        disabled={busy || !rows.length}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          const r = await fetch("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bulk: rows.map(([name, id, password]) => ({ name, id, password })) }) });
          const j = await r.json().catch(() => ({}));
          setBusy(false);
          if (!r.ok) return setMsg(j.error ?? "失敗しました");
          setMsg(`${j.done.length}人を追加しました${j.failed.length ? `\nできなかった人：\n${j.failed.join("\n")}` : ""}`);
          if (!j.failed.length) setText("");
          onDone();
        }}
        className="btn-primary w-full py-2.5 disabled:opacity-50"
      >
        <Busy busy={busy}>{rows.length ? `${rows.length}人を追加` : "追加"}</Busy>
      </button>
    </section>
  );
}
