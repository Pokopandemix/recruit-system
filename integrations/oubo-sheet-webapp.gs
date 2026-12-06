/**
 * 応募管理スプシ用：アプリからの「重複チェック」「追記」を受け付ける
 * このスプレッドシート（応募管理）の Apps Script に貼り付けて使う
 *
 * 1. 関数「setup」を実行 → 表示されたトークンを控える
 * 2. デプロイ → 新しいデプロイ → 種類「ウェブアプリ」
 *    実行ユーザー: 自分 / アクセスできるユーザー: 全員 → デプロイ → URLを控える
 */
const TAB = "Antrace";
// 列番号（A=1）
const C = { date: 1, source: 2, job: 3, name: 4, kana: 5, gender: 6, age: 7, phone: 8, staff: 10, st: 11, area: 12, residence: 13, memo: 14 };
const LABEL = { 1: "応募日", 2: "媒体", 3: "職", 4: "氏名", 5: "シメイ", 6: "性別", 7: "年", 8: "電話", 10: "担当", 11: "ST", 12: "面接", 13: "住まい", 14: "メモ" };
const WIDTH = 14; // A〜N

function setup() {
  const token = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty("TOKEN", token);
  SpreadsheetApp.getUi().alert("トークン（VercelのGAS_TOKENに入れる）:\n\n" + token);
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return out_({ error: "bad request" });
  }
  const token = PropertiesService.getScriptProperties().getProperty("TOKEN");
  if (!token || body.token !== token) return out_({ error: "unauthorized" });
  try {
    if (body.action === "check") return out_(check_(body.data || {}));
    if (body.action === "append") return out_(append_(body.data || {}));
    return out_({ error: "unknown action" });
  } catch (err) {
    return out_({ error: String(err) });
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

const nName_ = (s) => String(s || "").replace(/[\s　]/g, "");
const nKana_ = (s) => nName_(s).replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
function nPhone_(s) {
  const d = String(s || "").replace(/\D/g, "");
  return d.length === 10 && /^[789]/.test(d) ? "0" + d : d;
}
function isRed_(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || "");
  if (!m) return false;
  const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16);
  return r >= 170 && g < 110 && b < 110;
}

function check_(d) {
  const sh = SpreadsheetApp.getActive().getSheetByName(TAB);
  const n = sh.getLastRow() - 1;
  if (n < 1) return { hits: [] };
  const range = sh.getRange(2, 1, n, WIDTH);
  const vals = range.getDisplayValues();
  const colors = range.getFontColors();

  const name = nName_(d.name_kanji), kana = nKana_(d.name_kana), phone = nPhone_(d.phone);
  const age = String(d.age || ""), res = nName_(d.residence);
  const hits = [];
  vals.forEach((r, i) => {
    const m = [];
    if (phone && nPhone_(r[C.phone - 1]) === phone) m.push("電話");
    if (name && nName_(r[C.name - 1]) === name) m.push("名前");
    if (kana && nKana_(r[C.kana - 1]) === kana) m.push("カナ");
    if (!m.length) return;
    if (age && String(r[C.age - 1]) === age) m.push("年齢");
    if (res && r[C.residence - 1] && nName_(r[C.residence - 1]) === res) m.push("住まい");
    const reds = [];
    colors[i].forEach((c, j) => {
      if (isRed_(c) && r[j] !== "" && LABEL[j + 1]) reds.push(LABEL[j + 1]);
    });
    hits.push({
      row: i + 2,
      name: r[C.name - 1],
      phone: r[C.phone - 1],
      info: [r[C.date - 1], r[C.source - 1], r[C.job - 1], r[C.st - 1], r[C.staff - 1], r[C.memo - 1]].filter(String).join(" / "),
      matches: m,
      reds: reds,
    });
  });
  hits.sort((a, b) => b.matches.length - a.matches.length);
  return { hits: hits.slice(0, 20) };
}

function append_(d) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(TAB);
    // 最後の「応募日が入っている行」の次に書く（下のメモ欄は動かさない）
    const colA = sh.getRange(1, 1, sh.getLastRow(), 1).getDisplayValues();
    let last = 1;
    colA.forEach((r, i) => {
      if (/^\d{1,2}\/\d{1,2}/.test(r[0])) last = i + 1;
    });
    let row = last + 1;
    const nextVals = sh.getRange(row, 1, 1, WIDTH).getDisplayValues()[0];
    if (nextVals.some((v) => v !== "")) {
      sh.insertRowAfter(last);
    }

    const memo = [
      d.memo,
      d.days_per_week && "週" + String(d.days_per_week).replace(/^週/, ""),
      d.job && "仕事:" + d.job,
      d.other_applications && "他社:" + d.other_applications,
      d.start_available && "開始:" + d.start_available,
      d.visit_at && "来社:" + d.visit_at,
      d.impression && "感想:" + d.impression,
    ].filter(Boolean).join(" / ");

    const v = new Array(WIDTH).fill("");
    v[C.date - 1] = d.apply_date || Utilities.formatDate(new Date(), "Asia/Tokyo", "M/d");
    v[C.source - 1] = d.source || "";
    v[C.job - 1] = d.desired_job || "";
    v[C.name - 1] = d.name_kanji || "";
    v[C.kana - 1] = d.name_kana || "";
    v[C.gender - 1] = d.gender || "";
    v[C.age - 1] = d.age || "";
    v[C.phone - 1] = d.phone || "";
    v[C.area - 1] = d.location || "";
    v[C.residence - 1] = d.residence || "";
    v[C.memo - 1] = memo;

    sh.getRange(row, C.phone).setNumberFormat("@"); // 先頭の0を消さない
    sh.getRange(row, 1, 1, WIDTH).setValues([v]);

    // 右側の重複チェック列（Z〜AE）の数式を上の行からコピー
    const f = sh.getRange(last, 26, 1, 6).getFormulasR1C1()[0];
    if (f.some(Boolean)) sh.getRange(row, 26, 1, 6).setFormulasR1C1([f]);
    return { row: row };
  } finally {
    lock.releaseLock();
  }
}
