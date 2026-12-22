import { toYmd } from "@/lib/supabase";

// スプシ（Apps Script Webアプリ）を呼ぶ。トークンはサーバー側だけで使う
export async function callGas(body: Record<string, unknown>, wait = 45000): Promise<{ status: number; json: Record<string, unknown> }> {
  // スプシの応募日は必ず年月日（アプリに「12/7」で残っている人も 2026/12/07 にして送る）
  const data = body.data as Record<string, unknown> | undefined;
  if (typeof data?.apply_date === "string") body = { ...body, data: { ...data, apply_date: toYmd(data.apply_date) || data.apply_date } };
  const url = process.env.GAS_URL;
  const token = process.env.GAS_TOKEN;
  if (!url || !token) return { status: 500, json: { error: "GAS_URL / GAS_TOKEN が未設定です（Vercelの環境変数）" } };
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url.trim()))
    return { status: 500, json: { error: "GAS_URL の形が正しくありません（…/exec で終わるURLを入れてください）" } };
  // Apps Script は POST の結果を 302 で別URLに置くので、そこは GET で取りに行く
  // Vercelは60秒で打ち切るので、その前にこちらで止めて理由を返す
  const t0 = Date.now();
  let res: Response;
  try {
    res = await fetch(url.trim(), {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...body, token }),
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(wait),
  });
  } catch (e) {
    return { status: 504, json: { error: (e as Error).name === "TimeoutError" ? `スプシ（GAS）が${wait / 1000}秒たっても応答しません` : `スプシ（GAS）に接続できません：${(e as Error).message}` } };
  }
  const firstStatus = res.status;
  const loc = res.headers.get("location");
  let text = "";
  try {
    if (res.status >= 300 && res.status < 400 && loc) res = await fetch(loc, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(Math.max(5000, wait + 10000 - (Date.now() - t0))) });
    text = await res.text();
  } catch (e) {
    return { status: 504, json: { error: `スプシ（GAS）の結果を受け取れません：${(e as Error).name === "TimeoutError" ? "時間切れ" : (e as Error).message}` } };
  }
  try {
    return { status: 200, json: JSON.parse(text) };
  } catch {
    let hint = "";
    if (/accounts\.google|ServiceLogin|signin/i.test(text)) hint = "：ウェブアプリのアクセスが「全員」になっていません";
    else if (/doPost|関数が見つかりません|Script function not found/i.test(text)) hint = "：doPost が見つかりません（最新のコードでデプロイし直してください）";
    else if (res.status === 404) hint = "：GAS_URL が間違っています";
    return {
      status: 502,
      json: {
        error: `スプシ連携の応答が不正です (${firstStatus}→${res.status})${hint}`,
        detail: text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200),
      },
    };
  }
}
