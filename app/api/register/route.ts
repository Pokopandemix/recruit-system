import { waitUntil } from "@vercel/functions";
import { registerEntry } from "@/lib/register";
import type { Hit } from "@/lib/dup";
import type { EntryData } from "@/lib/supabase";

export const runtime = "nodejs";
export const maxDuration = 300;

// 登録ボタン：画面を閉じても最後まで（アプリ・スプシ・TimeTree）進める
export async function POST(req: Request) {
  const { f, start, known, exclude } = (await req.json()) as {
    f: EntryData;
    start: number;
    known?: { hits: Hit[]; sheetErr: string | null };
    exclude?: string | null;
  };
  if (!f?.name_kanji?.trim() && !f?.name_kana?.trim()) return Response.json({ error: "名前（漢字かカナ）は必須です" }, { status: 400 });
  const job = registerEntry(f, Number(start) || Date.now(), known, exclude ? String(exclude).slice(0, 30) : null);
  waitUntil(job); // 画面が閉じられても処理は止めない
  return Response.json(await job);
}
