// スプシ（Apps Script Webアプリ）を呼ぶ。トークンはサーバー側だけで使う
export async function callGas(body: Record<string, unknown>): Promise<{ status: number; json: Record<string, unknown> }> {
  const url = process.env.GAS_URL;
  const token = process.env.GAS_TOKEN;
  if (!url || !token) return { status: 500, json: { error: "GAS_URL / GAS_TOKEN が未設定です（Vercelの環境変数）" } };
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url.trim()))
    return { status: 500, json: { error: "GAS_URL の形が正しくありません（…/exec で終わるURLを入れてください）" } };
  // Apps Script は POST の結果を 302 で別URLに置くので、そこは GET で取りに行く
  let res = await fetch(url.trim(), {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...body, token }),
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(90000), // スプシが混んでいても待ち続けない
  });
  const firstStatus = res.status;
  const loc = res.headers.get("location");
  if (res.status >= 300 && res.status < 400 && loc) res = await fetch(loc, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(30000) });
  const text = await res.text();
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
