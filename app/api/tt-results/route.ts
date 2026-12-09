import { compute } from "@/lib/ob-events";
import { supabase, type Applicant } from "@/lib/supabase";
import { obPersonOf } from "@/lib/ob-assign";

export const runtime = "nodejs";
export const maxDuration = 300;

type Result = "アンクロ" | "クローズ" | "来ず" | "辞退" | "検討" | "ステイ" | "保留";
const PENDING = ["検討", "ステイ", "保留"]; // 面接はした・結果待ち（あとでクローズ/アンクロが来たら書き換える）
// タイトルから二次面接の結果を読む
function resultOf(title: string): Result | null {
  if (/アンクロ/.test(title)) return "アンクロ";
  if (/クローズ/.test(title)) return "クローズ";
  if (/来ず/.test(title)) return "来ず";
  if (/辞退|返信待ち|返信な[しい]|返信無し/.test(title)) return "辞退";
  if (/検討/.test(title)) return "検討";
  if (/ステイ/.test(title)) return "ステイ";
  if (/保留/.test(title)) return "保留";
  return null;
}
// 結果 → アプリの「来社」「実施/未実施」「クロ面結果」
const APP: Record<Result, Partial<Applicant>> = {
  クローズ: { ob_visit: "来社", interview_done: "実施", close_result: "クローズ" },
  アンクロ: { ob_visit: "来社", interview_done: "実施", close_result: "アンクロ" },
  来ず: { ob_visit: "来社なし", interview_done: "未実施" },
  辞退: { ob_visit: "辞退", interview_done: "実施前辞退" },
  検討: { ob_visit: "来社", interview_done: "実施", close_result: "検討" },
  ステイ: { ob_visit: "来社", interview_done: "実施", close_result: "ステイ" },
  保留: { ob_visit: "来社", interview_done: "実施", close_result: "保留" },
};
const held = (r: Result) => r === "アンクロ" || r === "クローズ" || PENDING.includes(r); // 面接をした

// Apps Script から1時間おきに呼ばれる。
// TimeTreeの二次面接（東京=黄・大阪=紫）の予定を過去分もすべて読み、結果が書いてあるものを
// ・アプリ：空欄の項目だけ埋める（手で入れた値は変えない）
// ・スプシ：items を返し、Apps Script 側が空欄だけ書く
export async function POST(req: Request) {
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  if (!process.env.GAS_TOKEN || token !== process.env.GAS_TOKEN) return Response.json({ error: "unauthorized" }, { status: 401 });
  const j = (await (await compute(new Request("http://local/api/timetree/ob?all&since=0&extra"))).json()) as {
    error?: string;
    events?: { title: string; start: number; area: string; applicant_id: string | null; zoom?: boolean }[];
    extra?: unknown[];
  };
  if (j.error || !j.events) return Response.json({ error: j.error ?? "TimeTreeを読めませんでした" }, { status: 502 });

  const now = Date.now();
  const items = j.events
    .filter((e) => e.start < now)
    .map((e) => ({ title: e.title ?? "", start: e.start, result: resultOf(e.title ?? ""), applicant_id: e.applicant_id, zoom: !!e.zoom }))
    .filter((x): x is typeof x & { result: Result } => !!x.result)
    .sort((a, b) => a.start - b.start);

  // OB者：LINEの振り分け（日時・東京/大阪）から。アプリは空欄だけ埋め、スプシ用に obs を返す
  const obs = j.events
    .filter((e) => e.start < now)
    .map((e) => ({ title: e.title ?? "", start: e.start, applicant_id: e.applicant_id, ob: obPersonOf(e.start, e.area) }))
    .filter((x): x is typeof x & { ob: string } => !!x.ob)
    .sort((a, b) => a.start - b.start);
  const obBy = new Map<string, string>();
  for (const o of obs) if (o.applicant_id) obBy.set(o.applicant_id, o.ob);

  // アプリ：人ごとに一番新しい予定の結果で、空欄だけ埋める
  const latest = new Map<string, Result>();
  const meet = new Map<string, string>(); // 面接をした予定（アンクロ/クローズ）の形式：タイトル・メモにZoomがあれば zoom、なければ対面
  for (const it of items) if (it.applicant_id) {
    latest.set(it.applicant_id, it.result);
    if (held(it.result)) meet.set(it.applicant_id, it.zoom ? "zoom" : "対面");
  }
  const app: string[] = [];
  const ids = [...new Set([...latest.keys(), ...obBy.keys()])];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("applicants").select("id,name_kanji,ob_visit,interview_done,close_result,visited,meet_type,ob_person").in("id", ids.slice(i, i + 200));
    // 1件ずつ待つと時間切れになるので、まとめて並べて更新する
    await Promise.all(
      ((data ?? []) as Applicant[]).map(async (a) => {
        const want: Partial<Applicant> = latest.has(a.id) ? APP[latest.get(a.id)!] : {};
        const patch: Partial<Applicant> = {};
        if (!a.ob_person && obBy.has(a.id)) patch.ob_person = obBy.get(a.id)!;
        for (const [k, v] of Object.entries(want) as [keyof Applicant, string][])
          if (!a[k] || (k === "close_result" && PENDING.includes(String(a[k])) && a[k] !== v)) (patch as Record<string, unknown>)[k] = v; // 検討などは新しい結果で書き換える
        if (want.ob_visit === "来社" && !a.visited) patch.visited = true;
        if (!a.meet_type && meet.has(a.id)) patch.meet_type = meet.get(a.id)!;
        if (!Object.keys(patch).length) return;
        const { error } = await supabase.from("applicants").update(patch).eq("id", a.id);
        if (!error) app.push(`${a.name_kanji}：${Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(" ")}`);
      })
    );
  }
  return Response.json({ extra: j.extra ?? [], obs: obs.map(({ title, start, ob }) => ({ title, start, ob })), items: items.map(({ title, start, result, zoom }) => ({ title, start, result, meet: held(result) ? (zoom ? "zoom" : "対面") : "" })), app });
}
