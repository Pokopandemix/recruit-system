import { supabase } from "@/lib/supabase";

export const runtime = "nodejs";

// スマホの通知の送り先を保存
export async function POST(req: Request) {
  const sub = (await req.json()) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  if (!sub?.endpoint?.startsWith("https://") || !sub.keys?.p256dh || !sub.keys?.auth)
    return Response.json({ error: "invalid" }, { status: 400 });
  const { error } = await supabase.from("push_subs").upsert({ endpoint: sub.endpoint, sub });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}
