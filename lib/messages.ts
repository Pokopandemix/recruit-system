// SMS文面とTimeTreeの予定メモ
import { pastDate, toIsoDateTime, type EntryData, coBase, coStaff } from "@/lib/supabase";

type P = EntryData & { pass_first?: boolean };

const SENDER = "黒岩";
const VENUE: Record<string, string> = {
  東京: "東京都豊島区南池袋1丁目16-15ダイヤゲート池袋 1階エントランス",
  大阪: "大阪府大阪市北区梅田1丁目13-1 大阪梅田ツインタワーズ・サウス 12Fエントランス",
};
const WD = "日月火水木金土";
// Zoom面接のURL（全員共通）
export const ZOOM_URL = "https://us06web.zoom.us/j/85652028557?pwd=RVl0fvF6F2Ra9BnBRBKfiIiLPhJ17f.1#success";
export const isZoom = (p: { meet_type?: string | null }) => /zoom/i.test(p.meet_type ?? "");
const ZOOM_JOIN = `当日はお時間になりましたら以下リンクよりご入室ください。\n${ZOOM_URL}`;

export const displayName = (p: P) => (p.name_kanji?.trim() || p.name_kana?.trim() || "").replace(/\s+/g, " ");
const company = (p: P) => coBase(p.company); // SMSは会社名だけ（担当者名は付けない）

// 「11/14(土) 18:00」→「11/14（土）18:00〜」
function interviewText(v?: string | null): string {
  const iso = toIsoDateTime(v);
  if (!iso || !pastDate(v)) return "〇/〇（〇）〇:〇〇〜";
  const [date, time] = iso.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":");
  return `${m}/${d}（${WD[new Date(y, m - 1, d).getDay()]}）${Number(hh)}:${mm}〜`;
}

export function smsText(p: P): string {
  const name = displayName(p) || "〇〇";
  if (!p.pass_first) {
    return `${name}様
初めまして。株式会社${company(p)}の採用担当、${SENDER}です。
この度は、${p.source || "〇〇"}に掲載中の「${p.job_title || p.desired_job || "〇〇"}」の求人にご応募いただき、ありがとうございます。

今日明日中に、5〜10分ほどお電話でお話しできればと思います。ご都合の悪い時間帯がございましたら、このSMSにご返信ください。
よろしくお願いいたします。`;
  }
  return `${name}様

株式会社${company(p)} 採用担当の${SENDER}です。先ほどは一次面談のご対応ありがとうございました。

【最終面接】${interviewText(p.second_interview_at || p.visit_at)}${isZoom(p) ? "（Zoom）" : ""}
${isZoom(p) ? ZOOM_JOIN : `【会場】${VENUE[p.location ?? ""] ?? VENUE["東京"]}
私服可、持ち物不要です。`}
当日の朝、担当スタッフから確認のSMSをお送りします。

無断欠席・無断遅刻の場合は、弊社グループ各社での採用を見送らせていただきます。欠席・遅刻の際は、必ず事前にご連絡ください。

お話できることを楽しみにしております！
引き続きどうぞ宜しくお願い致します。`;
}

// 初回連絡の2回目（電話がつながらなかったとき）
export const CALL_FROM = "090-9367-5749"; // 電話をかけた番号
export function smsText2(p: P): string {
  const name = displayName(p) || "〇〇";
  return `${name}様
株式会社${company(p)}の採用担当、${SENDER}です。

「${p.job_title || p.desired_job || "〇〇"}」の募集の件で、${CALL_FROM}よりお電話させていただきました。
お手すきの際に折り返しいただくか、電話面談をご希望でしたら、その旨をご返信いただけますと幸いです。
よろしくお願いいたします。`;
}

// 保留にしていた人へ、翌日に送る一次通過のご連絡（最終面接の候補日時つき）
export function passFirstText(p: P, slots: number[]): string {
  const name = displayName(p) || "〇〇";
  // 同じ日の枠はまとめて、続いている枠は「9:00〜13:00」のようにつなげる（1枠2時間）
  const hm = (t: number) => {
    const d = new Date(t + 9 * 3600e3);
    return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  };
  const byDay = new Map<string, [number, number][]>();
  for (const t of [...slots].sort((x, y) => x - y)) {
    const d = new Date(t + 9 * 3600e3);
    const key = `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${WD[d.getUTCDay()]}）`;
    const ranges = byDay.get(key) ?? [];
    const last = ranges[ranges.length - 1];
    if (last && last[1] === t) last[1] = t + 2 * 3600e3;
    else ranges.push([t, t + 2 * 3600e3]);
    byDay.set(key, ranges);
  }
  const list = byDay.size
    ? [...byDay].map(([day, rs]) => `・${day}${rs.map(([x, y]) => `${hm(x)}〜${hm(y)}`).join("／")}`).join("\n")
    : "・〇/〇（〇）〇:〇〇〜〇:〇〇";
  return `${name}様

株式会社${company(p)} 採用担当の${SENDER}です。
先日は一次面談のご対応ありがとうございました。
選考の結果、一次面談は【通過】となりました。

最終面接のご案内です。
${isZoom(p) ? "【場所】Zoom（オンライン。入室用のリンクは日時が決まり次第お送りします）" : `【場所】${p.location === "大阪" ? "梅田駅から徒歩5分" : "池袋駅から徒歩5分"}（詳しい住所は日時が決まり次第お送りします）`}

最終面接の日程を、下記の中からお選びください（面接は1〜2時間ほどです）。
${list}
ご希望の日にちと開始時間を、このSMSにご返信ください。
ご都合の合う日時がない場合は、平日19時以降・土日祝終日の中で、別の日程をご提示ください。

お話できることを楽しみにしております！
引き続きどうぞ宜しくお願い致します。`;
}

// 一次通過のご連絡の2通目（日時の返信が来たあと）
export function passFirstText2(p: P): string {
  return `ご確認ありがとうございます。承知致しました。
【日時】${interviewText(p.second_interview_at || p.visit_at)}
${isZoom(p) ? `【会場】Zoom（オンライン）

${ZOOM_JOIN}` : `【会場】${VENUE[p.location ?? ""] ?? VENUE["東京"]}
【服装・持ち物】指定なし（私服可・持ち物不要）`}

当日は、採用担当を兼ねる現場スタッフが対応いたします。当社では価値観や考え方を重視した採用を行っておりますので、どうぞ緊張なさらず、楽しくお話しできれば幸いです。

また、恐れ入りますが、無断欠席・無断遅刻の場合は、弊社グループ各社での採用を見送らせていただきます。欠席・遅刻の際は、必ず事前にご連絡ください。

お話できることを楽しみにしております！
引き続きどうぞ宜しくお願い致します。`;
}

// OB当日の朝のリマインド（担当スタッフから）
export function obRemindText(p: P & { ob_person?: string | null; meet_type?: string | null }): string {
  const name = displayName(p) || "〇〇";
  const iso = toIsoDateTime(p.second_interview_at);
  const time = iso ? `${Number(iso.slice(11, 13))}:${iso.slice(14, 16)}~` : "〇:〇〇~";
  const zoom = /zoom/i.test(p.meet_type ?? "");
  return `${name}様

お世話になっております、株式会社${company(p)}の${p.ob_person?.trim() || "〇〇"}です。

本日${time}最終面接についてのご連絡です。

${zoom ? `会場：Zoom\n${ZOOM_JOIN}` : `会場：${VENUE[p.location ?? ""] ?? VENUE["東京"]}`}

本日のご予定に相違がなければこちらにご返信お願いいたします。`;
}

// 面接で採用（クロ面結果＝クローズ）になった人へのお礼
export function passThanksText(p: P, tel?: string | null): string {
  return `${displayName(p) || "〇〇"}様

本日は面接にご参加いただき、ありがとうございました。

今後、採用に関するご連絡は【${tel?.trim() || "〇〇〇-〇〇〇〇-〇〇〇〇"}】より差し上げますので、電話番号のご登録をお願いいたします。

引き続きよろしくお願いいたします。`;
}

// iPhone は sms:番号&body= 、Android は sms:番号?body=
export function smsLink(phone: string | null | undefined, body: string): string {
  const ios = typeof navigator !== "undefined" && /iPhone|iPad|Mac/.test(navigator.userAgent);
  const num = (phone ?? "").replace(/[^\d+]/g, "");
  return `sms:${num}${ios ? "&" : "?"}body=${encodeURIComponent(body)}`;
}

// TimeTree：タイトルと予定メモ
export function ttTitle(p: P, fire = false, kari = true, sex = false): string {
  // 必ずカタカナ（ひらがなは変換）
  const kana = (p.name_kana ?? "").replace(/[\s　]+/g, "").replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  // 冒頭に(仮)（二次面接は付けない）、会社名・名前・年齢の間はスペースなし
  return `${kari ? "(仮)" : ""}${fire ? "🔥" : ""}${coStaff(p.company)}${company(p)}${kana || displayName(p).replace(/\s+/g, "")}(${p.age ?? ""})${sex ? (/女/.test(p.gender ?? "") ? "女" : /男/.test(p.gender ?? "") ? "男" : "") : ""}`;
}
// 週5以上なら🔥
export const isFire = (p: P) => Number((p.days_per_week ?? "").normalize("NFKC").match(/\d/)?.[0] ?? 0) >= 5;
// full=true は一次ヒアリング後（週の勤務日数・他社応募・スタート可能日・メモも入れる）
export function ttNote(p: P, full = false): string {
  const src = [p.source, p.job_title || p.desired_job].filter(Boolean).join(" ");
  return [
    `大阪or東京：${p.location === "大阪" || p.location === "東京" ? p.location : ""}`,
    `名前：${/[一-鿿]/.test(p.name_kanji ?? "") ? p.name_kanji : ""}`,
    `年齢：${p.age ?? ""}`,
    `電話番号：${p.phone ?? ""}`,
    `メールアドレス：${p.email ?? ""}`,
    `住所：${p.address || p.residence || ""}`,
    `応募媒体：${src}`,
    `週の勤務日数：${full ? p.days_per_week ?? "" : ""}`,
    `職歴：${p.job ?? ""}`,
    `現在：${p.current_status ?? ""}`,
    `他社応募：${full ? p.other_applications ?? "" : ""}`,
    `スタート可能日：${full ? p.start_available ?? "" : ""}`,
    `メモ：${full ? p.memo ?? "" : ""}`,
  ].join("\n");
}

// 登録時刻を10分単位で切り上げ（まとめて登録なら10分ずつずらす）
export function slotStart(offset = 0, now = new Date()): number {
  const step = 10 * 60000;
  return Math.ceil(now.getTime() / step) * step + offset * step;
}
