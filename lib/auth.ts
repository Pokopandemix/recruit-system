// ログインID ⇔ Supabaseのメールアドレス（IDだけで使えるよう、決まったドメインを付けて保存する）
// 英数字と . _ - だけのIDはそのまま、記号（@など）や日本語を含むIDは16進に変換して保存
export const ID_DOMAIN = "users.recruit-system-two.vercel.app";
const PLAIN = /^[a-z0-9._-]+$/;
const hex = (s: string) => [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (h: string) => new TextDecoder().decode(new Uint8Array((h.match(/../g) ?? []).map((x) => parseInt(x, 16))));

export const normId = (id: string) => id.trim().toLowerCase();
export const idToEmail = (id: string) => {
  const v = normId(id);
  return `${PLAIN.test(v) ? v : `x-${hex(v)}`}@${ID_DOMAIN}`;
};
export const emailToId = (email?: string | null) => {
  const local = (email ?? "").replace(`@${ID_DOMAIN}`, "");
  return local.startsWith("x-") ? unhex(local.slice(2)) : local;
};
// IDは記号もOK（空白だけ不可）。保存できる長さに収まるか確認
export function idError(id: string): string | null {
  const v = normId(id);
  if (!v) return "IDを入れてください";
  if (/\s/.test(v)) return "IDに空白は使えません";
  if (idToEmail(v).split("@")[0].length > 64) return "IDが長すぎます";
  return null;
}
export const PW_MIN = 8;
