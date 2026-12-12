// 1回だけ使う修正：アプリで応募日が空の人に、応募管理スプシ・合格者スプシの応募日を入れる（空欄だけ。入っている応募日は変えない）
// ログインした状態でブラウザから開く。/api/fix-apply-dates?dry=1 で確認だけ（書き込まない）
import { supabase, normKana, normName, normPhone } from "@/lib/supabase";
import { callGas } from "@/lib/gas";
import { parseDay, jstDay } from "@/lib/report";

export const runtime = "nodejs";
export const maxDuration = 300;

const IMPORT_DAY = "2026-12-06";
type S = { date: string; name: string; kana?: string; phone?: string; old?: boolean };

export async function GET(req: Request) {
  const dry = new URL(req.url).searchParams.has("dry");
  const { json } = await callGas({ action: "applyDates" });
  if (json.error) return Response.json({ error: `スプシ：${json.error}` }, { status: 502 });
  const sheet = [...((json.app as S[]) ?? []), ...((json.passer as S[]) ?? [])];

  // 電話・カナ・漢字 → 応募日（年月日）
  const idx = { phone: new Map<string, Set<string>>(), kana: new Map<string, Set<string>>(), kanji: new Map<string, Set<string>>() };
  const put = (m: Map<string, Set<string>>, k: string, d: string) => k && (m.get(k) ?? m.set(k, new Set()).get(k)!).add(d);
  for (const r of sheet) {
    let d = parseDay(r.date, "2026-01-01");
    if (!d || !/^\d{4}\//.test(r.date)) continue;
    if (!r.old && d < "2025-01-01") d = "2026" + d.slice(4); // 2026年スプシの「2021/6/22」などは年の打ち間違い → 2026年（合格者最新版の古い年はそのまま）
    const ph = normPhone(r.phone), ka = normKana(r.kana), kj = normName(r.name);
    if (ph.length >= 10) put(idx.phone, ph, d);
    if (ka.length >= 4) put(idx.kana, ka, d);
    if (kj.length >= 3) put(idx.kanji, kj, d);
  }

  const targets: { id: string; name_kanji: string; name_kana: string | null; phone: string | null; created_at: string; wrong: boolean }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("applicants").select("id,name_kanji,name_kana,phone,created_at,apply_date").range(from, from + 999);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    for (const a of data ?? []) {
      const created = jstDay(new Date(a.created_at));
      // 空欄の人と、12/6の一括登録で応募日が登録日（12/6）になっている人
      const wrong = created === IMPORT_DAY && parseDay(a.apply_date, created) === created;
      if (!(a.apply_date ?? "").trim() || wrong) targets.push({ ...a, wrong });
    }
    if (!data || data.length < 1000) break;
  }

  const byDate = new Map<string, string[]>(), fixDate = new Map<string, string[]>();
  const filled: string[] = [], unknown: string[] = [], ambiguous: string[] = [];
  for (const a of targets) {
    const created = jstDay(new Date(a.created_at));
    const ph = normPhone(a.phone), ka = normKana(a.name_kana), kj = normName(a.name_kanji);
    // 電話 → カナ → 漢字 の順に、見つかった時点で決める。登録日より後の応募日は使わない
    let dates: string[] | null = null;
    for (const [m, k] of [[idx.phone, ph], [idx.kana, ka], [idx.kanji, kj]] as const) {
      const s = k ? m.get(k) : undefined;
      if (s?.size) {
        dates = [...s].filter((d) => (a.wrong ? d < created : d <= created));
        break;
      }
    }
    const label = `${a.name_kanji}（登録 ${created}）`;
    if (!dates || !dates.length) {
      if (!a.wrong) unknown.push(label);
      continue;
    }
    // 複数回応募している人は、登録日に一番近い（最新の）応募日を使う
    if (dates.length > 1) ambiguous.push(`${label}：${dates.sort().join(" / ")} → ${dates[dates.length - 1]}`);
    const v = dates.sort()[dates.length - 1].replace(/-/g, "/");
    const m = a.wrong ? fixDate : byDate;
    (m.get(v) ?? m.set(v, []).get(v)!).push(a.id);
    if (dates.length === 1) filled.push(`${a.name_kanji}：${v}`);
  }
  // 同じ応募日の人をまとめて書き込む（1人ずつだと時間切れになる）
  if (!dry) {
    const jobs: (() => PromiseLike<{ error: { message: string } | null }>)[] = [];
    for (const [v, ids] of byDate)
      for (let i = 0; i < ids.length; i += 200) {
        const part = ids.slice(i, i + 200);
        jobs.push(() => supabase.from("applicants").update({ apply_date: v }).in("id", part).or("apply_date.is.null,apply_date.eq."));
      }
    for (const [v, ids] of fixDate)
      for (let i = 0; i < ids.length; i += 200) {
        const part = ids.slice(i, i + 200);
        jobs.push(() => supabase.from("applicants").update({ apply_date: v }).in("id", part));
      }
    for (let i = 0; i < jobs.length; i += 10) {
      const res = await Promise.all(jobs.slice(i, i + 10).map((f) => f()));
      const e = res.find((r) => r.error)?.error;
      if (e) return Response.json({ error: e.message }, { status: 500 });
    }
  }
  return Response.json({
    確認だけ: dry,
    応募日が空の人: targets.filter((a) => !a.wrong).length,
    応募日が12月6日になっていた人: targets.filter((a) => a.wrong).length,
    そのうち直した: [...fixDate.values()].reduce((n, v) => n + v.length, 0),
    入れた: filled.length + ambiguous.length,
    うち複数回応募で最新を入れた: ambiguous.length,
    スプシにいない: unknown.length,
    複数回応募の人: ambiguous,
    スプシにいない人: unknown,
  });
}
