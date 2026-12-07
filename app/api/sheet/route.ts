import { callGas } from "@/lib/gas";

// 応募管理スプシ（Apps Script Webアプリ）への中継。トークンをブラウザに出さないためサーバー側で送る
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const { status, json } = await callGas(await req.json());
  return Response.json(json, { status });
}
