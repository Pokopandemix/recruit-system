import { currentUser } from "@/lib/admin";

export const runtime = "nodejs";

// ブラックリスト送信フォーム（Googleフォーム）に代わりに入力して送信する
const FORM = "https://docs.google.com/forms/d/e/1FAIpQLSe4IwKzS1VNtPhYBj_m6AgB4H87e20ZijpvG9cxQK6XFJNPBA/formResponse";
const BL_STATUS = ["求人クレームリスク", "求人バッティング", "その他"] as const;
const MEDIA = ["Indeed", "バイトル", "engage"];

type Body = {
  last?: string; first?: string; lastKana?: string; firstKana?: string;
  phone?: string; age?: string; source?: string;
  status?: string; other?: string; detail?: string;
};

export async function POST(req: Request) {
  try {
    const me = await currentUser();
    if (!me) return Response.json({ error: "ログインしてください" }, { status: 401 });
    const b = (await req.json()) as Body;
    const t = (s?: string | null) => (s ?? "").trim();
    if (!t(b.last) || !t(b.first) || !t(b.lastKana) || !t(b.firstKana))
      return Response.json({ error: "苗字・名前（漢字とフリガナ）を入れてください" }, { status: 400 });
    if (!BL_STATUS.includes(b.status as never)) return Response.json({ error: "ブラックステータスを選んでください" }, { status: 400 });

    const writer = (me.user_metadata?.name as string) || (me.email ?? "").split("@")[0];
    const src = t(b.source);
    const media = MEDIA.find((m) => m.toLowerCase() === src.toLowerCase()) ?? "その他";
    const f = new URLSearchParams({
      "entry.1312601859": writer,
      "entry.2086051376": t(b.last),
      "entry.776757327": t(b.first),
      "entry.1122006144": t(b.lastKana),
      "entry.17988298": t(b.firstKana),
      "entry.456999682": t(b.phone).replace(/\D/g, ""),
      "entry.290921770": t(b.age).replace(/\D/g, ""),
      "entry.939262306": media,
      "entry.537825244": media === "その他" ? src || "不明" : "",
      "entry.1706822397": b.status!,
      "entry.107186639": t(b.other),
      "entry.1060787872": t(b.detail),
      pageHistory: "0,1,2",
    });
    const r = await fetch(FORM, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: f.toString(),
      redirect: "follow",
    });
    const html = await r.text();
    if (!r.ok || !/記入ありがとうございました|freebirdFormviewerViewResponseConfirmation/.test(html))
      return Response.json({ error: `フォームに送れませんでした（${r.status}）` }, { status: 502 });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
