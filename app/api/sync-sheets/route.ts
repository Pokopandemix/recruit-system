import { syncSheets } from "@/lib/sheet-sync";

export const runtime = "nodejs";
export const maxDuration = 60;

// 応募管理スプシ・合格表の内容をアプリに反映する。{ apply: false } で確認だけ
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { apply?: boolean };
  try {
    return Response.json(await syncSheets(!!b.apply));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
