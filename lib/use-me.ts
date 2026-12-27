"use client";
// ログイン中の自分（リーダーか・担当者名）とスタッフ一覧。ページをまたいで1回だけ読む
import { useEffect, useState } from "react";
import type { Me, Staff } from "@/lib/staff";

let meP: Promise<Me | null> | null = null;
let staffP: Promise<Staff[]> | null = null;

export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    meP ??= fetch("/api/me")
      .then((r) => r.json())
      .then((j) => (j.error ? null : ({ staff_names: [], leader: false, staff: null, ...j } as Me)))
      .catch(() => null);
    let on = true;
    meP.then((m) => on && setMe(m));
    return () => {
      on = false;
    };
  }, []);
  return me;
}

export function useStaff(): [Staff[], (name: string) => Promise<Staff[]>] {
  const [list, setList] = useState<Staff[]>([]);
  useEffect(() => {
    staffP ??= fetch("/api/staff")
      .then((r) => r.json())
      .then((j) => (j.list ?? []) as Staff[])
      .catch(() => []);
    let on = true;
    staffP.then((l) => on && setList(l));
    return () => {
      on = false;
    };
  }, []);
  // 一覧にない名前を足す（だれでも）
  const add = async (name: string) => {
    const r = await fetch("/api/staff", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "add", name }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? "追加できませんでした");
    staffP = Promise.resolve(j.list as Staff[]);
    setList(j.list);
    return j.list as Staff[];
  };
  return [list, add];
}
