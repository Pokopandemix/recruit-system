import webpush from "web-push";
import { supabase } from "@/lib/supabase";
import { fmt } from "@/lib/calls";
import { waitUntil } from "@vercel/functions";
import { obCached } from "@/lib/ob-events";

export const runtime = "nodejs";
export const maxDuration = 60;

// 1分おきにスプシのApps Scriptから呼ばれる：時節の10分前になった人を通知
export async function POST(req: Request) {
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  if (!process.env.GAS_TOKEN || token !== process.env.GAS_TOKEN) return Response.json({ error: "unauthorized" }, { status: 401 });
  // ついでに5分ごとに面接スケジュール（TimeTree）を温めて、開いたときにすぐ出るように
  if (new Date().getMinutes() % 5 === 0) waitUntil(obCached().catch(() => {}));
  // 1時間ごと（毎時0分）：アプリの内容をスプシ（応募管理ST・合格表）に書く。時間がかかるので別の関数で動かす
  if (new Date().getMinutes() === 0)
    waitUntil(
      fetch(new URL("/api/push-sheets/auto", req.url), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) })
        .then(() => {})
        .catch(() => {}),
    );
  const { VAPID_PRIVATE_KEY, NEXT_PUBLIC_VAPID_PUBLIC_KEY } = process.env;
  if (!VAPID_PRIVATE_KEY || !NEXT_PUBLIC_VAPID_PUBLIC_KEY) return Response.json({ error: "VAPIDキーがありません" }, { status: 500 });
  webpush.setVapidDetails("mailto:noreply@example.com", NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

  const now = Date.now();
  const { data: due, error } = await supabase
    .from("applicants")
    .select("id,name_kanji,name_kana,age,next_call_at")
    .eq("in_call", true)
    .eq("active", true)
    .or("pass_first.is.null,pass_first.eq.false") // 一次通過・辞退の人は出さない
    .is("call_notified_at", null)
    .gte("next_call_at", new Date(now - 30 * 60000).toISOString())
    .lte("next_call_at", new Date(now + 10 * 60000).toISOString());
  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!due?.length) return Response.json({ sent: 0 });

  const { data: subs } = await supabase.from("push_subs").select("endpoint,sub");
  let sent = 0;
  for (const a of due) {
    const payload = JSON.stringify({
      title: `📞 ${fmt(a.next_call_at).split(" ")[1]} 時節`,
      body: `${a.name_kanji || a.name_kana}${a.age ? `(${a.age})` : ""} に電話`,
      tag: `call-${a.id}`,
      url: "/calls",
    });
    for (const s of subs ?? []) {
      try {
        await webpush.sendNotification(s.sub as webpush.PushSubscription, payload);
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await supabase.from("push_subs").delete().eq("endpoint", s.endpoint); // 無効になった送り先
      }
    }
    await supabase.from("applicants").update({ call_notified_at: new Date().toISOString() }).eq("id", a.id);
  }
  return Response.json({ sent, people: due.length });
}
