import { revalidateTag } from "next/cache";
import { compute, obCached } from "@/lib/ob-events";

export const runtime = "nodejs";
export const maxDuration = 60;

// 直近の面接スケジュール（TimeTreeの二次面接・前後20日）。中身は lib/ob-events.ts
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (q.has("debug")) return compute(req);
  try {
    if (q.has("fresh")) revalidateTag("ob-events");
    return Response.json(await obCached(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
