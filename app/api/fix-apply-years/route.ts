// 修正：スプシ（応募管理・合格表）では2025年以前の応募なのに、アプリでは2026年の応募日になっている人を直す
// ログインした状態でブラウザから開く。/api/fix-apply-years で確認だけ、?apply=1 で書き込む
// 対象は一括登録（12/6）までにアプリへ入った人だけ（それより後にアプリに入れた人は、入れた日＝応募日なので触らない）
import { supabase, normKana, normName, normPhone, toIsoDate } from "@/lib/supabase";
import { fetchSheets } from "@/lib/report-sheets";
import { jstDay } from "@/lib/report";

export const runtime = "nodejs";
export const maxDuration = 300;

const IMPORT_DAY = "2026-12-06";
type P = { date: string; age: string };

export async function GET(req: Request) {
  const apply = new URL(req.url).searchParams.has("apply");
  const sh = await fetchSheets("2000-01-01");
  const idx = { phone: new Map<string, P[]>(), kana: new Map<string, P[]>(), kanji: new Map<string, P[]>() };
  const put = (m: Map<string, P[]>, k: string, p: P) => k && (m.get(k) ?? m.set(k, []).get(k)!).push(p);
  const add = (day: string, kanji: string, kana: string, age: string, phone: string) => {
    const date = (day ?? "").replace(/\//g, "-");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const p = { date, age: (age ?? "").normalize("NFKC").trim() };
    const ph = normPhone(phone), ka = normKana(kana), kj = normName(kanji);
    if (ph.length >= 10) put(idx.phone, ph, p);
    if (ka.length >= 4) put(idx.kana, ka, p);
    if (kj.length >= 3) put(idx.kanji, kj, p);
  };
  for (const [day, , kanji, kana, , age, phone] of sh.apply) add(day, kanji, kana, age, phone);
  for (const [day, kanji, kana, , age] of sh.passer) add(day, kanji, kana, age, "");

  const fixes: { id: string; name: string; app: string; sheet: string; all: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("applicants").select("id,name_kanji,name_kana,phone,age,created_at,apply_date").range(from, from + 999);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    for (const a of data ?? []) {
      if (jstDay(new Date(a.created_at)) > IMPORT_DAY) continue;
      const appDay = toIsoDate(a.apply_date);
      if (!appDay || appDay < "2026-01-01") continue;
      const age = String(a.age ?? "").normalize("NFKC").trim();
      let hit: P[] | null = null;
      for (const [m, k] of [[idx.phone, normPhone(a.phone)], [idx.kana, normKana(a.name_kana)], [idx.kanji, normName(a.name_kanji)]] as const) {
        let s = k ? m.get(k) : undefined;
        // 名前で見つけたときは年齢が近い行だけ（同姓同名の別人を避ける）
        if (s?.length && m !== idx.phone && age && !isNaN(+age)) s = s.filter((p) => !p.age || isNaN(+p.age) || Math.abs(+p.age - +age) <= 2);
        if (s?.length) {
          hit = s;
          break;
        }
      }
      if (!hit) continue;
      const dates = [...new Set(hit.map((p) => p.date))].sort();
      if (dates.some((d) => d >= "2026-01-01")) continue; // スプシでも2026年に応募がある
      const last = dates[dates.length - 1];
      const [y, mo, d] = last.split("-").map(Number);
      fixes.push({ id: a.id, name: a.name_kanji || a.name_kana || "", app: appDay, sheet: `${y}/${mo}/${d}`, all: dates.join(" / ") });
    }
    if (!data || data.length < 1000) break;
  }
  if (apply) {
    for (let i = 0; i < fixes.length; i += 10) {
      const res = await Promise.all(fixes.slice(i, i + 10).map((f) => supabase.from("applicants").update({ apply_date: f.sheet }).eq("id", f.id)));
      const e = res.find((r) => r.error)?.error;
      if (e) return Response.json({ error: e.message }, { status: 500 });
    }
  }
  return Response.json({
    書き込んだ: apply,
    直す人数: fixes.length,
    一覧: fixes.map((f) => `${f.name}：アプリ ${f.app} → スプシ ${f.sheet}${f.all.includes(" / ") ? `（スプシの応募日 ${f.all}）` : ""}`),
  });
}
