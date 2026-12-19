import { ttLogin, ttCalendarId, ttEvents, ttGrayLabel, ttObLabels } from "@/lib/timetree";
import { supabase, normName, normKana } from "@/lib/supabase";
import { unstable_cache } from "next/cache";

type Raw = { uuid: string; title: string; note?: string | null; start_at: number; end_at?: number; all_day: boolean; label_id?: number };
const ms = (t: number) => (t < 1e12 ? t * 1000 : t);

// OBタブ用：TimeTreeの二次面接（来社）の予定を、アプリの人とつないで返す
// 二次面接＝東京は黄色・大阪は紫のラベルの予定（一次はグレー）
export async function compute(req: Request): Promise<Response> {
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR) return Response.json({ error: "TimeTreeの設定がありません" }, { status: 500 });
  const debug = new URL(req.url).searchParams.has("debug");
  try {
    const s = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
    const cal = await ttCalendarId(s, TIMETREE_CALENDAR);
    const [all, labels] = await Promise.all([ttEvents(s, cal, new URL(req.url).searchParams.get("since")) as Promise<Raw[]>, ttGrayLabel(s, cal).catch(() => ({ gray: null, all: [] }))]);
    const ob = ttObLabels(labels.all as never);
    const now = Date.now();
    const every = new URL(req.url).searchParams.has("all"); // 過去分もすべて（スプシ整備用）
    const win = all.filter((e) => (every || !e.all_day) && (every || // スプシ整備用は終日の予定も見る
       (ms(e.start_at) > now - 20 * 864e5 && ms(e.start_at) < now + 20 * 864e5)));
    if (debug)
      return Response.json(
        win
          .sort((a, b) => a.start_at - b.start_at)
          .map((e) => ({ ob: e.label_id === ob.tokyo ? "東京" : e.label_id === ob.osaka ? "大阪" : "", t: new Date(ms(e.start_at) + 9 * 3600000).toISOString().slice(0, 16), min: e.end_at ? Math.round((ms(e.end_at) - ms(e.start_at)) / 60000) : null, label: e.label_id, title: e.title }))
      );

    const isOb = (e: Raw) => !/スタート|電話/.test(e.title ?? "") && (e.label_id === ob.tokyo || e.label_id === ob.osaka);
    const evs = win.filter(isOb);

    // 名前で人を探す（3文字以上）
    const data: { id: string; name_kanji: string | null; name_kana: string | null; age: string | null; active: boolean; created_at: string | null }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data: d, error } = await supabase.from("applicants").select("id,name_kanji,name_kana,age,active,created_at").range(from, from + 999);
      if (error) throw new Error(error.message);
      data.push(...(d ?? []));
      if (!d || d.length < 1000) break;
    }
    type H = { id: string; age: string | null; active: boolean; created_at: string | null };
    const index = new Map<string, H[]>();
    // 同じ人が2回登録されているときは、新しく登録した方
    const newest = (l: H[]) => [...l].sort((x, y) => String(y.created_at ?? "").localeCompare(String(x.created_at ?? "")))[0];
    for (const p of data ?? []) {
      for (const k of [normName(p.name_kanji), normKana(p.name_kana)]) {
        if (k.length < 3) continue;
        index.set(k, [...(index.get(k) ?? []), { id: p.id, age: p.age, active: p.active, created_at: p.created_at }]);
      }
    }
    const keys = [...index.keys()].sort((a, b) => b.length - a.length);
    const out = evs.map((e) => {
      const text = normKana(`${e.title ?? ""} ${e.note ?? ""}`);
      const key = keys.find((k) => text.includes(k));
      let hit = key ? index.get(key)! : [];
      if (hit.length > 1) {
        const age = /[(（](\d{2})[)）]/.exec(e.title ?? "")?.[1];
        const byAge = age ? hit.filter((h) => h.age === age) : hit;
        const act = byAge.filter((h) => h.active); // 同名なら進行中の人
        hit = byAge.length === 1 ? byAge : act.length === 1 ? act : act.length > 1 && age ? [newest(act)] : [];
      }
      // 見つからなければ「名字の頭3文字＋年齢」で探す（スガワラ/スガハラのような表記ゆれ）
      if (hit.length !== 1) {
        const age = /[(（](\d{2})[)）]/.exec((e.title ?? "").normalize("NFKC"))?.[1];
        const kana = text.match(/[ァ-ヶー]{4,}/g)?.sort((x, y) => y.length - x.length)[0];
        if (age && kana) {
          const near = data.filter((p) => p.age === age && normKana(p.name_kana).startsWith(kana.slice(0, 3)));
          const act = near.filter((p) => p.active);
          const one = near.length === 1 ? near : act.length === 1 ? act : act.length > 1 ? [newest(act)] : [];
          if (one.length === 1) hit = [{ id: one[0].id, age: one[0].age, active: one[0].active, created_at: one[0].created_at }];
        }
      }
      return { uuid: e.uuid, title: e.title, start: ms(e.start_at), area: e.label_id === ob.tokyo ? "東京" : "大阪", applicant_id: hit.length === 1 ? hit[0].id : null, zoom: /zoom|ズーム/i.test(`${e.title ?? ""} ${e.note ?? ""}`.normalize("NFKC")) };
    });
    // スプシ整備用：合格連絡・オリテ・スタートの予定（終日も含む）。名前の照合はApps Script側
    const extra = new URL(req.url).searchParams.has("extra")
      ? all
          .map((e) => {
            const t = (e.title ?? "").normalize("NFKC");
            const kind = /合格連絡済/.test(t) ? "pass" : /オリテ/.test(t) && !/辞退|来ず|落ち/.test(t) ? "orite" : /スタート/.test(t) && !/辞退|落ち/.test(t) ? "start" : null;
            if (!kind) return null;
            const name = /名前[:：]\s*([^・\n]+)/.exec((e.note ?? "").normalize("NFKC"))?.[1] ?? ""; // メモの「名前:漢字/カナ」だけ使う
            const d = new Date(ms(e.start_at) + 9 * 3600000);
            return { kind, title: e.title ?? "", name: name.trim(), start: ms(e.start_at), date: `${d.getUTCMonth() + 1}/${d.getUTCDate()}` };
          })
          .filter(Boolean)
          .sort((a, b) => a!.start - b!.start)
      : undefined;
    return Response.json({ events: out, extra });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

// TimeTreeの読み込みは20秒以上かかるので、結果をVercelに保存して（全地域共通）すぐ返す。
// 5分たったら、次のアクセスは保存分を返しつつ裏で取り直す（GASの1分おきの呼び出しで5分ごとに温めておく）
export const obCached = unstable_cache(
  async () => {
    const j = await (await compute(new Request("http://local/api/timetree/ob"))).json();
    if (j.error) throw new Error(j.error);
    return j as { events: unknown[] };
  },
  ["ob-events-v1"],
  { revalidate: 300, tags: ["ob-events"] }
);
