import { supabase, applyStep, deriveStage, STEPS, fromIsoDate, type Applicant } from "@/lib/supabase";
import { currentUser } from "@/lib/admin";

export const runtime = "nodejs";

type Body = { applicantId: string; kind: string; ref: string; answer: string; note?: string; fp: string; toData: boolean };

// 確認事項への回答を保存。元データにも反映する種類（一次結果の通過・落ち・辞退、落ち理由、応募日、スタート日）はアプリの記録も直す
export async function POST(req: Request) {
  const b = (await req.json()) as Body;
  const answer = (b.answer ?? "").trim();
  if (!b.applicantId || !b.kind || !answer) return Response.json({ error: "回答が空です" }, { status: 400 });
  const me = await currentUser();
  const { error } = await supabase.from("report_answers").upsert(
    {
      applicant_id: b.applicantId,
      kind: b.kind,
      ref: b.ref ?? "",
      answer,
      note: (b.note ?? "").trim() || null,
      fp: b.fp ?? "",
      by_name: (me?.user_metadata?.name as string) || me?.email || null,
      created_at: new Date().toISOString(),
    },
    { onConflict: "applicant_id,kind,ref" }
  );
  if (error) return Response.json({ error: /report_answers/.test(error.message) ? "先にSupabaseで 017_reports.sql を実行してください" : error.message }, { status: 500 });

  let patch: Partial<Applicant> | null = null;
  if (b.toData) {
    if (b.kind === "first" && ["通過", "落ち", "辞退"].includes(answer)) {
      const { data: a } = await supabase.from("applicants").select("*").eq("id", b.applicantId).single();
      if (a) {
        if (answer === "通過") {
          const next = applyStep(a as Applicant, 0, true);
          patch = { active: true, end_type: null, hold_since: null, stage: deriveStage(next) };
          STEPS.forEach((st) => ((patch as Record<string, unknown>)[st.key] = next[st.key]));
        } else if (answer === "落ち") patch = { active: false, end_type: "不採用", hold_since: null };
        else patch = { active: false, end_type: "脱落", hold_since: null, dropout_reason: "辞退" };
      }
    } else if (b.kind === "first_reason") patch = { dropout_reason: answer };
    else if (b.kind === "apply" && /^\d{4}-\d{2}-\d{2}$/.test(answer)) patch = { apply_date: answer.replace(/-/g, "/") };
    else if (b.kind === "start" && /^\d{4}-\d{2}-\d{2}$/.test(answer)) patch = { start_date: fromIsoDate(answer) };
  }
  if (patch) {
    const { error: e } = await supabase.from("applicants").update(patch).eq("id", b.applicantId);
    if (e) return Response.json({ error: `回答は保存しましたが、アプリの記録を直せませんでした：${e.message}` }, { status: 500 });
  }
  return Response.json({ ok: true, updated: !!patch });
}
