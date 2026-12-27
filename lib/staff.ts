// スタッフ一覧（OB者・クロ面者のボタン）とリーダーの編集範囲
// 一覧は report_settings の key="staff" に保存（表を増やさない）。表記ゆれは aliases にまとめる
export type Staff = { name: string; aliases: string[] };
export type Me = { uid: string; id: string; name: string; admin: boolean; leader: boolean; staff: string | null; staff_names: string[] };

// 名前の比べ方：全角半角・空白の違いは同じとみなす
export const normName = (s?: string | null) => (s ?? "").normalize("NFKC").replace(/\s+/g, "").trim();

// その人の名前と表記ゆれ（比べる形にしたもの）
export function namesOf(list: Staff[], name: string | null | undefined): string[] {
  const n = normName(name);
  if (!n) return [];
  const s = list.find((x) => normName(x.name) === n || x.aliases.some((y) => normName(y) === n));
  if (s) return [...new Set([normName(s.name), ...s.aliases.map(normName)].filter(Boolean))];
  return [n];
}

// 表記ゆれを正式な名前にそろえる（一覧にない名前はそのまま）
export function canonical(list: Staff[], v: string | null | undefined): string {
  const n = normName(v);
  const s = list.find((x) => normName(x.name) === n || x.aliases.some((a) => normName(a) === n));
  return s?.name ?? (v ?? "").trim();
}

// 編集できるか：リーダーは OB者 が自分の人だけ（リーダー以外は今まで通り全員）
export function canEdit(me: Me | null | undefined, a: { ob_person?: string | null } | null | undefined): boolean {
  if (!me) return true; // 読み込み中は止めない（データベース側でも確認している）
  if (!me.leader) return true;
  return !!a && me.staff_names.includes(normName(a.ob_person));
}
