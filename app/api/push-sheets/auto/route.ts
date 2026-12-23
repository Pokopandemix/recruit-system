import { waitUntil } from "@vercel/functions";
import { pushSheets } from "@/lib/sheet-push";

export const runtime = "nodejs";
export const maxDuration = 300;

// 1時間ごとに push/due（GASから毎分）から呼ばれる：直近2日のアプリの更新をスプシに書く（スプシの空欄だけ）
export async function POST(req: Request) {
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  if (!process.env.GAS_TOKEN || token !== process.env.GAS_TOKEN) return Response.json({ error: "unauthorized" }, { status: 401 });
  waitUntil(
    pushSheets(true, 2)
      .then((r) => console.log("push-sheets auto", r.changed.length, "人", r.failed.join(" / ")))
      .catch((e) => console.error("push-sheets auto", (e as Error).message)),
  );
  return Response.json({ ok: true });
}
