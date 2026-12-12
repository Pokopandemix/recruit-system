// 応募者がガイズマスタ（VS入社済み）・ブラックリストに載っていないかを調べる
import { loadGuys, matchGuys } from "@/lib/guys";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const p = await req.json();
  try {
    return Response.json({ hits: matchGuys(p, await loadGuys()) });
  } catch (e) {
    return Response.json({ hits: [], error: (e as Error).message });
  }
}
