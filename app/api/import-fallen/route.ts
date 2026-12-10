// 1回だけ使う取り込み：応募管理スプシでSTが「落ち」の人のうち、アプリにいない人を「一次落ち」としてアプリに追加
// ログインした状態でブラウザから開く。/api/import-fallen?dry=1 で確認だけ（追加しない）
import { supabase, normKana, normName, normPhone } from "@/lib/supabase";
import { callGas } from "@/lib/gas";

export const runtime = "nodejs";
export const maxDuration = 300;

type Row = { row: number; apply_date: string; source: string; job: string; name: string; kana: string; gender: string; age: string; phone: string; staff: string; area: string; residence: string; memo: string };

export async function GET(req: Request) {
  const dry = new URL(req.url).searchParams.has("dry");
  const { json } = await callGas({ action: "fallen" });
  if (json.error) return Response.json({ error: `スプシ：${json.error}` }, { status: 502 });
  const rows = (json.rows as Row[]) ?? [];

  // アプリにいる人（電話・カナ・漢字）
  const phones = new Set<string>(), kanas = new Set<string>(), kanjis = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("applicants").select("phone,name_kana,name_kanji").range(from, from + 999);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    for (const a of data ?? []) {
      const ph = normPhone(a.phone), ka = normKana(a.name_kana), kj = normName(a.name_kanji);
      if (ph) phones.add(ph);
      if (ka.length >= 4) kanas.add(ka);
      if (kj.length >= 3) kanjis.add(kj);
    }
    if (!data || data.length < 1000) break;
  }

  const add: Record<string, unknown>[] = [];
  const skipped: number[] = [];
  for (const r of rows) {
    const ph = normPhone(r.phone), ka = normKana(r.kana), kj = normName(r.name);
    if (!ph && !ka && !kj) continue;
    if ((ph && phones.has(ph)) || (ka.length >= 4 && kanas.has(ka)) || (kj.length >= 3 && kanjis.has(kj))) {
      skipped.push(r.row);
      continue;
    }
    // 同じ人がスプシに2回あっても1人だけ
    if (ph) phones.add(ph);
    if (ka.length >= 4) kanas.add(ka);
    if (kj.length >= 3) kanjis.add(kj);
    const t = (v: string) => String(v ?? "").trim() || null;
    add.push({
      apply_date: t(r.apply_date),
      source: t(r.source),
      desired_job: t(r.job),
      job_title: t(r.job),
      name_kanji: t(r.name) ?? "",
      name_kana: ka || null,
      gender: /女/.test(r.gender) ? "女" : /男/.test(r.gender) ? "男" : t(r.gender),
      age: t(r.age),
      phone: ph || null,
      staff: t(r.staff),
      location: r.area === "大阪" || r.area === "東京" ? r.area : null,
      residence: t(r.residence),
      memo: t(r.memo),
      stage: "応募",
      pass_first: false,
      active: false,
      end_type: "不採用",
      dropout_reason: "一次落ち（スプシから取り込み）",
      in_call: false,
      archived_at: new Date().toISOString(),
      sources: "応募管理スプシ取り込み",
    });
  }
  if (dry) return Response.json({ 確認だけ: true, スプシの落ち: rows.length, アプリに既にいる: skipped.length, 追加する人数: add.length, 例: add.slice(0, 5).map((a) => `${a.apply_date} ${a.name_kanji} ${a.name_kana ?? ""}`) });

  let done = 0;
  const errors: string[] = [];
  for (let i = 0; i < add.length; i += 200) {
    const { error } = await supabase.from("applicants").insert(add.slice(i, i + 200));
    if (error) errors.push(error.message);
    else done += Math.min(200, add.length - i);
  }
  return Response.json({ 確認だけ: false, スプシの落ち: rows.length, アプリに既にいる: skipped.length, 追加した人数: done, エラー: errors });
}
