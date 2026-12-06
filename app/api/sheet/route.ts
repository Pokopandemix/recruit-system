// 応募管理スプシ（Apps Script Webアプリ）への中継。トークンをブラウザに出さないためサーバー側で送る
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const url = process.env.GAS_URL;
  const token = process.env.GAS_TOKEN;
  if (!url || !token) {
    return Response.json({ error: "GAS_URL / GAS_TOKEN が未設定です（Vercelの環境変数）" }, { status: 500 });
  }
  const body = await req.json();
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...body, token }),
    redirect: "follow",
  });
  const text = await res.text();
  try {
    return Response.json(JSON.parse(text));
  } catch {
    return Response.json({ error: "スプシ連携の応答が不正です" }, { status: 502 });
  }
}
