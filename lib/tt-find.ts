// アプリの人に対応するTimeTreeの予定を探す（一次面談＝東京・大阪ラベル以外 / 二次面接＝東京・大阪ラベル）
import { normKana, normName, toIsoDateTime, type Applicant } from "@/lib/supabase";
import { ttEvents, ttGrayLabel, ttObLabels } from "@/lib/timetree";

export type RawEv = Record<string, unknown>;
export const evMs = (t: unknown) => (Number(t) < 1e12 ? Number(t) * 1000 : Number(t));

export async function ttFindEvent(s: string, cal: string, p: Applicant, kind: "first" | "second"): Promise<RawEv | null> {
  const [events, labels] = await Promise.all([ttEvents(s, cal) as unknown as Promise<RawEv[]>, ttGrayLabel(s, cal).catch(() => ({ gray: null, all: [] }))]);
  const ob = ttObLabels(labels.all as never);
  const isOb = (e: RawEv) => e.label_id === ob.tokyo || e.label_id === ob.osaka;
  // 二次：アプリに記録した予定IDがあればそれ
  if (kind === "second") {
    const uuid = (p.tt_second ?? "").split("|")[0];
    const hit = uuid && events.find((e) => String(e.uuid ?? e.id) === uuid && !e.deactivated_at);
    if (hit) return hit;
  }
  const kana = normKana(p.name_kana);
  const kanji = normName(p.name_kanji);
  const cands = events.filter((e) => {
    if (e.all_day || e.deactivated_at) return false;
    if (kind === "first" ? isOb(e) : !isOb(e)) return false;
    if (kind === "second" && /スタート|電話/.test(String(e.title ?? ""))) return false;
    const t = normKana(String(e.title ?? ""));
    const tk = normName(String(e.title ?? ""));
    if (!((kana.length >= 3 && t.includes(kana)) || (kanji.length >= 2 && tk.includes(kanji)))) return false;
    const age = /[(（](\d{2})[)）]/.exec(String(e.title ?? "").normalize("NFKC"))?.[1];
    return !age || !p.age || age === String(p.age);
  });
  if (!cands.length) return null;
  // アプリの日時に一番近い予定
  const iso = toIsoDateTime(kind === "first" ? p.first_at : p.second_interview_at);
  const target = iso ? new Date(`${iso}:00+09:00`).getTime() : Date.now();
  return cands.sort((x, y) => Math.abs(evMs(x.start_at) - target) - Math.abs(evMs(y.start_at) - target))[0];
}
