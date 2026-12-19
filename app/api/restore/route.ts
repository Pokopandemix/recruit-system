import { callGas } from "@/lib/gas";
import { supabase, normKana, normName, normPhone } from "@/lib/supabase";

export const runtime = "nodejs";
export const maxDuration = 60;

// アプリから消えた人を、応募管理スプシの行から戻す（スプシには書かない）
// body: { kana, age?, area?, second_interview_at? }
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { kana?: string; age?: string | null; area?: string | null; second_interview_at?: string | null };
  const kana = normKana(b.kana);
  if (kana.length < 3) return Response.json({ error: "カナが短すぎます" }, { status: 400 });
  // すでにアプリにいれば、その人を返す
  const { data: same, error: e1 } = await supabase.from("applicants").select("id,name_kana,created_at").ilike("name_kana", `${kana.slice(0, 2)}%`);
  if (e1) return Response.json({ error: e1.message }, { status: 500 });
  const already = (same ?? []).filter((x) => normKana(x.name_kana) === kana).sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0];
  if (already) return Response.json({ id: already.id, existed: true });

  const from = new Date(Date.now() - 180 * 864e5 + 9 * 3600e3).toISOString().slice(0, 10);
  const { json } = await callGas({ action: "reportSheets", from });
  if (json.error) return Response.json({ error: String(json.error) }, { status: 502 });
  const rows = ((json.apply as string[][]) ?? []).filter((r) => normKana(r[3]) === kana && (!b.age || !r[5] || String(r[5]).normalize("NFKC") === b.age));
  const r = rows[rows.length - 1]; // いちばん新しい応募
  if (!r) return Response.json({ notFound: true });
  const [date, source, kanji, kana2, gender, age, phone, st, area] = r;
  const m = String(date ?? "").normalize("NFKC").match(/(\d{4})\D(\d{1,2})\D(\d{1,2})/);
  const passed = /^(〇|○)$/.test(String(st ?? "").trim());
  const loc = /東京|大阪/.test(area ?? "") ? area : b.area || null;
  const { data, error } = await supabase
    .from("applicants")
    .insert({
      apply_date: m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : null,
      source: (source ?? "").trim() || null,
      name_kanji: normName(kanji) ? String(kanji).trim() : normKana(kana2),
      name_kana: normKana(kana2),
      gender: (gender ?? "").trim() || null,
      age: (age ?? "").trim() || null,
      phone: normPhone(phone) || null,
      location: loc,
      second_interview_at: b.second_interview_at ?? null,
      pass_first: passed,
      stage: passed ? "一次通過" : "応募",
      active: true,
      sources: "応募管理から復元",
    })
    .select("id")
    .single();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ id: data.id, name: kanji });
}
