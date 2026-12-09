import { ttLogin, ttCalendarId, ttEvents, ttGrayLabel, ttObLabels } from "@/lib/timetree";

export const runtime = "nodejs";
export const maxDuration = 60;

const ms = (t: number) => (t < 1e12 ? t * 1000 : t);

// タイトルから二次面接の結果を読む
// アンクロ/クローズ → 実施＋クロ面結果、来ず → 未実施、辞退 → 実施前辞退
function resultOf(title: string): "アンクロ" | "クローズ" | "来ず" | "辞退" | null {
  if (/アンクロ/.test(title)) return "アンクロ";
  if (/クローズ/.test(title)) return "クローズ";
  if (/来ず/.test(title)) return "来ず";
  if (/辞退/.test(title)) return "辞退";
  return null;
}

// 合格者スプシ（J列 実施/未実施・O列 クロ面結果）を埋めるために、Apps Script から1時間おきに呼ばれる。
// TimeTreeの二次面接（東京=黄・大阪=紫）の予定を過去分もすべて読み、結果が書いてあるものだけ返す。
// スプシへの書き込みは Apps Script 側（空欄のときだけ書く）
export async function POST(req: Request) {
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  if (!process.env.GAS_TOKEN || token !== process.env.GAS_TOKEN) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { TIMETREE_EMAIL, TIMETREE_PASSWORD, TIMETREE_CALENDAR } = process.env;
  if (!TIMETREE_EMAIL || !TIMETREE_PASSWORD || !TIMETREE_CALENDAR) return Response.json({ error: "TimeTreeの設定がありません" }, { status: 500 });
  try {
    const s = await ttLogin(TIMETREE_EMAIL, TIMETREE_PASSWORD);
    const cal = await ttCalendarId(s, TIMETREE_CALENDAR);
    const [all, labels] = await Promise.all([ttEvents(s, cal, "0"), ttGrayLabel(s, cal)]);
    const ob = ttObLabels(labels.all as never);
    const now = Date.now();
    const items = all
      .filter((e) => !e.all_day && (e.label_id === ob.tokyo || e.label_id === ob.osaka) && ms(e.start_at) < now)
      .map((e) => ({ title: e.title ?? "", start: ms(e.start_at), result: resultOf(e.title ?? "") }))
      .filter((x) => x.result)
      .sort((a, b) => a.start - b.start);
    return Response.json({ items, total: all.length });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
