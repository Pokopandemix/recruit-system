// 応募管理スプシ（Apps Script Webアプリ）への中継。トークンをブラウザに出さないためサーバー側で送る
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const url = process.env.GAS_URL;
  const token = process.env.GAS_TOKEN;
  if (!url || !token) {
    return Response.json({ error: "GAS_URL / GAS_TOKEN が未設定です（Vercelの環境変数）" }, { status: 500 });
  }
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url.trim())) {
    return Response.json({ error: "GAS_URL の形が正しくありません（…/exec で終わるURLを入れてください）" }, { status: 500 });
  }
  const body = await req.json();
  // Apps Script は POST の結果を 302 で別URLに置くので、そこは GET で取りに行く
  let res = await fetch(url.trim(), {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...body, token }),
    redirect: "manual",
    cache: "no-store",
  });
  const firstStatus = res.status;
  const loc = res.headers.get("location");
  if (res.status >= 300 && res.status < 400 && loc) {
    res = await fetch(loc, { method: "GET", cache: "no-store" });
  }
  const text = await res.text();
  try {
    return Response.json(JSON.parse(text));
  } catch {
    let hint = "";
    if (/accounts\.google|ServiceLogin|signin/i.test(text)) hint = "：ウェブアプリのアクセスが「全員」になっていません";
    else if (/doPost|関数が見つかりません|Script function not found/i.test(text)) hint = "：doPost が見つかりません（最新のコードでデプロイし直してください）";
    else if (res.status === 404) hint = "：GAS_URL が間違っています";
    return Response.json(
      { error: `スプシ連携の応答が不正です (${firstStatus}→${res.status})${hint}`, debug: { url: url.replace(/(\/s\/.{6}).*(.{4}\/\w+)$/, "$1…$2"), loc: loc?.slice(0, 50) }, detail: text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200) },
      { status: 502 }
    );
  }
}
