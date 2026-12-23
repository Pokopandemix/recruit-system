import { pushSheets } from "@/lib/sheet-push";

export const runtime = "nodejs";
export const maxDuration = 300;

// アプリの内容を応募管理スプシ（ST）・合格表に書く（スプシの空欄だけ）。{ apply: false } で確認だけ
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { apply?: boolean };
  try {
    return Response.json(await pushSheets(!!b.apply));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
