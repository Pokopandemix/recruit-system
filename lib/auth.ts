// ログインID ⇔ Supabaseのメールアドレス（IDだけで使えるよう、決まったドメインを付けて保存する）
export const ID_DOMAIN = "users.recruit-system-two.vercel.app";
export const idToEmail = (id: string) => {
  const v = id.trim().toLowerCase();
  return v.includes("@") ? v : `${v}@${ID_DOMAIN}`;
};
export const emailToId = (email?: string | null) => (email ?? "").replace(`@${ID_DOMAIN}`, "");
// IDは英数字と . _ - だけ（3〜30文字）、パスワードは8文字以上
export const ID_RE = /^[a-z0-9._-]{3,30}$/;
export const PW_MIN = 8;
