import { supabase } from "@/lib/supabase";
import { DEFAULT_SETTINGS, type ReportSettings } from "@/lib/report";

export const runtime = "nodejs";

// 集計の設定（有効応募の年齢・集計する会社・Wantedly・地域の振り分け）
export async function POST(req: Request) {
  const v = (await req.json()) as Partial<ReportSettings>;
  const value: ReportSettings = {
    ageMax: v.ageMax == null ? null : Math.max(0, Math.round(Number(v.ageMax))) || null,
    companies: Array.isArray(v.companies) && v.companies.length ? v.companies.map(String) : null,
    wantedlyObAsFirst: v.wantedlyObAsFirst ?? DEFAULT_SETTINGS.wantedlyObAsFirst,
    areaMap: Object.fromEntries(Object.entries(v.areaMap ?? {}).filter(([, a]) => ["東京", "大阪", "不明"].includes(a as string))) as ReportSettings["areaMap"],
  };
  const { error } = await supabase.from("report_settings").upsert({ key: "main", value, updated_at: new Date().toISOString() });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true, value });
}
