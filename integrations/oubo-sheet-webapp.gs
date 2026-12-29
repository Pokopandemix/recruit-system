/**
 * 【アプリ連携】応募管理スプシ用：アプリからの「重複チェック」「追記」を受け付ける
 * 既存のコードとぶつからないよう、名前はすべて APP_ / app で始めています。
 * 新しいファイル（＋ → スクリプト）に貼り付けて使ってください。
 *
 * 1. 関数「appSetup」を実行 → 表示されたトークンを控える
 * 2. デプロイ → 新しいデプロイ → 種類「ウェブアプリ」
 *    実行ユーザー: 自分 / アクセスできるユーザー: 全員 → デプロイ → URLを控える
 */
const APP_TAB = "Antrace";
const APP_WIDTH = 16; // 読み取る列数（A〜P）

// 1行目の見出しから列を探す（見つからなければ既定の列）
function appCols_(sh, headRow) {
  const head = (headRow || sh.getRange(1, 1, 1, APP_WIDTH).getDisplayValues()[0]).map((h) => String(h).trim());
  const find = (names, def) => {
    for (const n of names) {
      const i = head.findIndex((h) => h === n || h.indexOf(n) === 0);
      if (i >= 0) return i + 1;
    }
    return def;
  };
  const c = {
    source: find(["媒体"], 2),
    job: find(["職"], 3),
    name: find(["氏名"], 4),
    kana: find(["シメイ", "ふりがな", "ひらがな"], 5),
    gender: find(["性別"], 6),
    age: find(["年"], 7),
    phone: find(["電話番号", "電話"], 8),
    staff: find(["最終担当", "担当"], 10),
    st: find(["ST"], 11),
    area: find(["面接"], 12),
    residence: find(["住まい"], 13),
    memo: find(["メモ"], 14),
    firstDay: find(["一次面談日"], 15), // 一次面談の日（応募が来た日＝一次面談の日）
    reason: find(["落ち理由"], 0), // 一次落ちの理由
  };
  c.date = c.source > 1 ? c.source - 1 : 1;
  return c;
}

function appSetup() {
  const token = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty("APP_TOKEN", token);
  SpreadsheetApp.getUi().alert("トークン（VercelのGAS_TOKENに入れる）:\n\n" + token);
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return appOut_({ error: "bad request" });
  }
  const token = PropertiesService.getScriptProperties().getProperty("APP_TOKEN");
  if (!token || body.token !== token) return appOut_({ error: "unauthorized" });
  try {
    if (body.action === "check") return appOut_(appCheck_(body.data || {}));
    if (body.action === "append") return appOut_(appAppend_(body.data || {}));
    if (body.action === "passer") {
      const res = appPasser_(body.items || []);
      res.bases = appSyncBases_();
      return appOut_(res);
    }
    if (body.action === "ob") return appOut_(appOb_(body.data || {}));
    if (body.action === "applyDates") return appOut_(appApplyDates_());
    if (body.action === "passerJobs") return appOut_(appPasserJobs_(body.items || []));
    if (body.action === "passerSet") return appOut_(appPasserSet_(body.data || {}));
    if (body.action === "setjob") return appOut_(appSetJob_(body.items || []));
    if (body.action === "fallen") return appOut_(appFallen_());
    if (body.action === "reportSheets") return appOut_(appReportSheets_(body.from || ""));
    if (body.action === "guys") return appOut_(appGuys_());
    if (body.action === "firstResult") return appOut_(appFirstResult_(body.data || {}));
    return appOut_({ error: "unknown action" });
  } catch (err) {
    return appOut_({ error: String(err) });
  }
}

function appOut_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function appName_(s) {
  return String(s || "").replace(/[\s　]/g, "");
}
function appKata_(s) {
  return appName_(s).replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}
function appHira_(s) {
  return String(s || "").replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}
function appPhone_(s) {
  let d = String(s || "").replace(/\D/g, "");
  if (/^81[1-9]/.test(d) && (d.length === 11 || d.length === 12)) d = "0" + d.slice(2); // +81 → 0始まり
  return d.length === 10 && /^[789]/.test(d) ? "0" + d : d;
}
function appIsRed_(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || "");
  if (!m) return false;
  const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16);
  return r >= 170 && g < 110 && b < 110;
}

// 入力規則の選択肢を取り出す（リスト or 範囲）。選択肢型でなければ null
function appOptions_(rule) {
  const t = rule.getCriteriaType();
  const vals = rule.getCriteriaValues();
  if (t === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) return vals[0].map(String);
  if (t === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE)
    return vals[0].getDisplayValues().map((r) => r[0]).filter(String);
  return null;
}

// 応募日の列を下から見て、days日より古い日付が5行続いた所の次の行番号を返す（年なしの M/D は直近の過去の日付とみなす）
function appRecentStart_(sh, col, last, days) {
  const n = Math.min(last - 1, 3000);
  const top = last - n + 1;
  const vals = sh.getRange(top, col, n, 1).getValues();
  const now = new Date();
  const limit = now.getTime() - days * 86400000;
  let start = top, old = 0;
  for (let i = n - 1; i >= 0; i--) {
    const v = vals[i][0];
    let t = null;
    if (v instanceof Date) t = v.getTime();
    else {
      const m = /^(?:(\d{4})\/)?(\d{1,2})\/(\d{1,2})/.exec(String(v));
      if (m) {
        let dt = new Date(m[1] ? Number(m[1]) : now.getFullYear(), Number(m[2]) - 1, Number(m[3]));
        if (!m[1] && dt.getTime() > now.getTime() + 86400000) dt = new Date(now.getFullYear() - 1, Number(m[2]) - 1, Number(m[3]));
        t = dt.getTime();
      }
    }
    if (t === null) continue; // 日付のない行（メモ欄など）は飛ばす
    if (t < limit) {
      if (++old >= 5) break;
    } else {
      old = 0;
      start = top + i; // 3ヶ月以内で一番上の行
    }
  }
  return Math.max(2, start);
}

// 照合用の一覧（3ヶ月以内の行の 行番号・氏名・カナ・電話）を10分だけ覚えておく。スプシを毎回読むと遅いため
const APP_CACHE_SEC = 600;
const APP_CACHE_CHUNK = 400;
function appKeysLoad_(sh) {
  const head = sh.getRange(1, 1, 1, APP_WIDTH).getDisplayValues()[0];
  const C = appCols_(sh, head);
  const last = sh.getLastRow();
  const list = [];
  if (last >= 2) {
    // 調べるのは応募日が3ヶ月以内の行だけ
    const from = appRecentStart_(sh, C.date, last, 92);
    const c0 = Math.min(C.name, C.kana, C.phone), c1 = Math.max(C.name, C.kana, C.phone);
    sh.getRange(from, c0, last - from + 1, c1 - c0 + 1).getValues().forEach((k, i) => {
      const n = appName_(k[C.name - c0]), ka = appKata_(k[C.kana - c0]), ph = appPhone_(k[C.phone - c0]);
      if (n || ka || ph) list.push([i + from, n, ka, ph]);
    });
  }
  appKeysSave_({ head: head, C: C, list: list });
  return { head: head, C: C, list: list };
}
function appKeysSave_(o) {
  const cache = CacheService.getScriptCache();
  const put = { app_meta: JSON.stringify({ head: o.head, C: o.C, n: Math.ceil(o.list.length / APP_CACHE_CHUNK) }) };
  for (let i = 0; i * APP_CACHE_CHUNK < o.list.length; i++)
    put["app_keys_" + i] = JSON.stringify(o.list.slice(i * APP_CACHE_CHUNK, (i + 1) * APP_CACHE_CHUNK));
  cache.putAll(put, APP_CACHE_SEC);
}
function appKeysCached_() {
  const cache = CacheService.getScriptCache();
  const meta = cache.get("app_meta");
  if (!meta) return null;
  const m = JSON.parse(meta);
  const names = [];
  for (let i = 0; i < m.n; i++) names.push("app_keys_" + i);
  const got = cache.getAll(names);
  let list = [];
  for (const k of names) {
    if (!got[k]) return null;
    list = list.concat(JSON.parse(got[k]));
  }
  return { head: m.head, C: m.C, list: list };
}

function appCheck_(d) {
  const t0 = Date.now();
  let sh = null;
  const sheet = () => sh || (sh = SpreadsheetApp.getActive().getSheetByName(APP_TAB));
  const K = appKeysCached_() || appKeysLoad_(sheet());
  const head = K.head, C = K.C;

  const name = appName_(d.name_kanji), kana = appKata_(d.name_kana), phone = appPhone_(d.phone);
  const age = String(d.age || ""), res = appName_(d.residence);
  const hits = [];
  K.list.forEach((k) => {
    const m = [];
    if (phone && k[3] === phone) m.push("電話");
    if (name && k[1] === name) m.push("名前");
    if (kana && k[2] === kana) m.push("カナ");
    if (!m.length || hits.length >= 20) return; // 詳細を読むのは20件まで
    const rowNo = k[0];
    const rg = sheet().getRange(rowNo, 1, 1, APP_WIDTH);
    const r = rg.getDisplayValues()[0];
    if (age && String(r[C.age - 1]) === age) m.push("年齢");
    if (res && r[C.residence - 1] && appName_(r[C.residence - 1]) === res) m.push("住まい");
    const reds = [];
    rg.getFontColors()[0].forEach((c, j) => {
      if (appIsRed_(c) && r[j] !== "") reds.push(head[j] || "列" + (j + 1));
    });
    hits.push({
      row: rowNo,
      name: r[C.name - 1],
      phone: r[C.phone - 1],
      info: [r[C.date - 1], r[C.source - 1], r[C.job - 1], r[C.st - 1], r[C.staff - 1], r[C.memo - 1]]
        .filter(String)
        .join(" / "),
      matches: m,
      reds: reds,
    });
  });
  hits.sort((a, b) => b.matches.length - a.matches.length);
  return { hits: hits.slice(0, 20), ms: Date.now() - t0, cached: !sh || undefined };
}

function appAppend_(d) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t0 = Date.now();
    const sh = SpreadsheetApp.getActive().getSheetByName(APP_TAB);
    const LABELS_ = sh.getRange(1, 1, 1, APP_WIDTH).getDisplayValues()[0];
    const C = appCols_(sh, LABELS_);
    // 最後の「応募日が入っている行」の次に書く（下のメモ欄は動かさない）
    const colDate = sh.getRange(1, C.date, sh.getLastRow(), 1).getValues();
    let last = 1;
    colDate.forEach((r, i) => {
      if (r[0] instanceof Date || /^(\d{4}\/)?\d{1,2}\/\d{1,2}/.test(String(r[0]))) last = i + 1;
    });
    const row = last + 1;
    const nextVals = sh.getRange(row, 1, 1, APP_WIDTH).getDisplayValues()[0];
    if (nextVals.some((v) => v !== "")) sh.insertRowAfter(last);

    // 右側の重複チェック列（Z〜AE）の数式は書き込む前に読む（書いた後に読むと再計算待ちで遅い）
    const f = sh.getRange(last, 26, 1, 6).getFormulasR1C1()[0];

    const extra = [];
    const v = new Array(APP_WIDTH).fill("");
    const set = (col, val) => {
      if (col >= 1 && col <= APP_WIDTH) v[col - 1] = val == null ? "" : String(val);
    };
    const applyDay = d.apply_date || Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy/MM/dd");
    set(C.date, applyDay);
    set(C.firstDay, applyDay); // 一次面談日＝応募日
    set(C.source, d.source);
    set(C.job, d.desired_job);
    set(C.name, d.name_kanji);
    set(C.kana, appKata_(d.name_kana)); // カタカナ・スペースなし
    set(C.gender, /女/.test(d.gender || "") ? "女" : /男/.test(d.gender || "") ? "男" : d.gender);
    set(C.age, d.age);
    set(C.phone, d.phone);
    set(C.area, d.location);
    set(C.residence, d.residence);
    set(C.st, d.st); // 対象外など

    // プルダウン（入力規則）のある列は、選択肢に合う値に寄せる。合わなければ空にしてメモへ
    const rules = sh.getRange(row, 1, 1, APP_WIDTH).getDataValidations()[0];
    rules.forEach((rule, j) => {
      if (!rule || !v[j]) return;
      const opts = appOptions_(rule);
      if (!opts) return;
      const val = v[j];
      const hit =
        opts.find((o) => o === val) ||
        opts.find((o) => o && val.indexOf(o) >= 0) ||
        opts.find((o) => o && o.indexOf(val) >= 0);
      if (hit) v[j] = hit;
      else {
        extra.push((LABELS_[j] || "列" + (j + 1)) + ":" + val);
        v[j] = "";
      }
    });

    const memo = [
      d.memo,
      d.days_per_week && "週" + String(d.days_per_week).replace(/^週/, ""),
      d.job && "職歴:" + d.job,
      d.other_applications && "他社:" + d.other_applications,
      d.start_available && "開始:" + d.start_available,
      d.visit_at && "来社:" + d.visit_at,
      d.impression && "感想:" + d.impression,
    ]
      .concat(extra)
      .filter(Boolean)
      .join(" / ");
    set(C.memo, memo);

    sh.getRange(row, C.phone).setNumberFormat("@"); // 先頭の0を消さない
    sh.getRange(row, 1, 1, APP_WIDTH).setValues([v]);

    // 右側の重複チェック列（Z〜AE）の数式を上の行からコピー
    if (f.some(Boolean)) sh.getRange(row, 26, 1, 6).setFormulasR1C1([f]);
    // ST（J列）が「ブラックリスト」→紫、「過去V入社済み」→青（条件付き書式でも同じ色になる）
    if (d.st === "ブラックリスト" || d.st === "過去V入社済み")
      sh.getRange(row, 1, 1, sh.getMaxColumns()).setBackground(d.st === "ブラックリスト" ? "#b4a7d6" : "#9fc5e8");

    // 覚えている照合用の一覧にも足す（行を挿入したときは行番号がずれるので作り直し）
    const K = appKeysCached_();
    if (K) {
      if (nextVals.some((x) => x !== "")) CacheService.getScriptCache().remove("app_meta");
      else {
        K.list.push([row, appName_(d.name_kanji), appKata_(d.name_kana), appPhone_(d.phone)]);
        appKeysSave_(K);
      }
    }
    return { row: row, ms: Date.now() - t0 };
  } finally {
    lock.releaseLock();
  }
}


// ===== 合格者スプシ（2026~合格者記録タブ）：TimeTreeのスタート予定日を反映 =====
// 開始可能日 = スタート予定日（M/D）。その日になったら「スタート」列を「スタート」に（空欄のときだけ）
const APP_PASSER_ID = "1NMWdNp5XgRwiQIFaS0A-Yn39ce4UnKdOB7oQtRBS6so";
const APP_PASSER_TABS = ["2026~合格者記録"];
const APP_PASSER_OLD_ID = "1-okgtVhXBjBwhZ70gobQJfXjvyajqqiTwCbOtcte158"; // 合格者最新版
function appPasserSheet_() {
  const ss = SpreadsheetApp.openById(APP_PASSER_ID);
  for (const n of APP_PASSER_TABS) {
    const sh = ss.getSheetByName(n);
    if (sh) return sh;
  }
  return ss.getSheets()[0];
}

function appPasserKey_(s) {
  return String(s || "")
    .normalize("NFKC")
    .replace(/[\s　]/g, "")
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

function appPasser_(items) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = appPasserSheet_();
    const last = sh.getLastRow();
    const head = sh.getRange(1, 1, 1, Math.min(sh.getLastColumn(), 40)).getDisplayValues()[0].map((h) => String(h).trim());
    const cDate = (head.indexOf("スタート予定日") + 1) || (head.indexOf("開始可能日") + 1);
    const cSt = (head.indexOf("フェーズ") + 1) || (head.indexOf("スタート") + 1);
    if (!cDate || !cSt) throw new Error("見出しが見つかりません（スタート予定日・フェーズ）");
    const cKanji = (head.indexOf("名前（漢字）") + 1) || 2;
    const cKana = (head.indexOf("名前(ひらがな)") + 1) || cKanji + 1;
    const kanjiCol = sh.getRange(1, cKanji, last, 1).getDisplayValues();
    const kanaCol = sh.getRange(1, cKana, last, 1).getDisplayValues();
    const names = kanjiCol.map((r, i) => [r[0], kanaCol[i][0]]);
    const dates = sh.getRange(1, cDate, last, 1).getDisplayValues();
    const sts = sh.getRange(1, cSt, last, 1).getDisplayValues();
    const cOb = head.indexOf("二次面接日") + 1;
    const obs = cOb ? sh.getRange(1, cOb, last, 1).getDisplayValues() : [];
    const updated = [];
    const notFound = [];
    items.forEach((it) => {
      const k = appPasserKey_(it.kanji);
      const kana = appPasserKey_(it.kana);
      let row = -1;
      for (let i = last - 1; i >= 1; i--) {
        if ((k && appPasserKey_(names[i][0]) === k) || (kana && appPasserKey_(names[i][1]) === kana)) {
          row = i;
          break;
        }
      }
      if (row < 0) return notFound.push(it.kanji);
      const notes = [];
      if (it.start && dates[row][0] !== it.start) {
        sh.getRange(row + 1, cDate).setNumberFormat("@").setValue(it.start);
        notes.push("開始可能日 " + it.start);
      }
      if (cOb && it.ob && obs[row][0] !== it.ob) {
        sh.getRange(row + 1, cOb).setValue(it.ob);
        notes.push("二次面接日 " + it.ob);
      }
      if (it.started && !sts[row][0]) {
        sh.getRange(row + 1, cSt).setValue("スタート");
        notes.push("スタート");
      }
      if (notes.length) updated.push(it.kanji + "：" + notes.join(" / ") + "（" + (row + 1) + "行目）");
    });
    return { updated: updated, notFound: notFound };
  } finally {
    lock.releaseLock();
  }
}

// ===== OBタブ：二次面接の結果を合格者スプシに書く（行がなければ追加） =====
const APP_OB_COLS = [
  ["interview_done", "実施/未実施"],
  ["meet_type", "対面/zoom"],
  ["ob_person", "OB者"],
  ["ob_result", "OB結果"],
  ["close_person", "クロ面者"],
  ["close_result", "クロ面結果"],
  ["pass_contact", "合格連絡"],
  ["ob_day", "二次面接日"], // 二次面接（OB）の日（yyyy/MM/dd）
];
const APP_OB_FREE = ["OB者", "クロ面者", "OB結果"]; // 自由記述（OB結果は ○△×）

function appOb_(d) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = appPasserSheet_();
    const head = appPasserHead_(sh);
    const found = appPasserRow_(sh, head, d);
    const row = found.row, added = found.added;
    APP_OB_COLS.forEach(([key, n]) => {
      const c = head.indexOf(n) + 1;
      if (!c || d[key] === undefined) return;
      const cell = sh.getRange(row, c);
      if (APP_OB_FREE.indexOf(n) >= 0) cell.clearDataValidations();
      cell.setValue(d[key] == null ? "" : String(d[key]));
    });
    return { row: row, added: added };
  } finally {
    lock.releaseLock();
  }
}

function appPasserHead_(sh) {
  const width = Math.min(sh.getLastColumn(), 40);
  return sh.getRange(1, 1, 1, width).getDisplayValues()[0].map((h) => String(h).trim());
}
// 名前（漢字かカナ）で行を探す（下から）。なければ名前の入っている最後の行の次に追加
function appPasserRow_(sh, head, d) {
  const last = sh.getLastRow();
  const col = (n, def) => (head.indexOf(n) + 1) || def;
  const cKanji = col("名前（漢字）", 2);
  const cKana = col("名前(カタカナ)", cKanji + 1);
  const k = appPasserKey_(d.name_kanji);
  const kana = appPasserKey_(d.name_kana);
  const names = sh.getRange(1, cKanji, last, 2).getDisplayValues();
  let row = -1;
  for (let i = last - 1; i >= 1; i--) {
    if ((k && appPasserKey_(names[i][0]) === k) || (kana && appPasserKey_(names[i][cKana - cKanji]) === kana)) {
      row = i + 1;
      break;
    }
  }
  let added = false;
  if (row < 0) {
    // 名前が入っている最後の行の次に追加
    let end = 1;
    names.forEach((r, i) => {
      if (String(r[0]).trim()) end = i + 1;
    });
    row = end + 1;
    if (row > sh.getMaxRows()) sh.insertRowAfter(end);
    const base = [
      ["応募日", d.apply_date],
      ["名前（漢字）", d.name_kanji],
      ["名前(カタカナ)", appKata_(d.name_kana)],
      ["性別", /女/.test(d.gender || "") ? "女" : /男/.test(d.gender || "") ? "男" : ""],
      ["年齢", d.age],
      ["媒体名", d.source],
    ];
    base.forEach(([n, v]) => {
      const c = head.indexOf(n) + 1;
      if (c && v) sh.getRange(row, c).setNumberFormat("@").setValue(String(v));
    });
    added = true;
  }
  // 対応拠点：応募管理の「面接」（東京/大阪）に合わせる（応募管理が空欄なら、合格表が空欄のときだけアプリの拠点）
  const cBase = head.indexOf("対応拠点") + 1;
  if (cBase) {
    const now = String(sh.getRange(row, cBase).getDisplayValue()).trim();
    const area = appApplyArea_(d) || (!now && /東京|大阪/.test(d.location || "") ? (/東京/.test(d.location) ? "東京" : "大阪") : "");
    if (area && area !== now) sh.getRange(row, cBase).setValue(area);
  }
  // 業種：アプリに表示している職種をそのまま入れる（毎回上書き）
  const cJob = head.indexOf("業種") + 1;
  if (cJob && d.job) {
    try {
      sh.getRange(row, cJob).setValue(String(d.job));
    } catch (e) {}
  }
  return { row: row, added: added };
}

// ===== 採用管理カード → 合格者スプシ：見出し名ごとに書く（行がなければ追加） =====
// data: { name_kanji, name_kana, ...基本, values: { 見出し: 値 }, dates: [日付の見出し] }
function appPasserSet_(d) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = appPasserSheet_();
    const head = appPasserHead_(sh);
    const found = appPasserRow_(sh, head, d);
    const dates = d.dates || [];
    const failed = [];
    Object.keys(d.values || {}).forEach((n) => {
      const c = head.indexOf(n) + 1;
      if (!c) return failed.push(n + "（列なし）");
      let v = d.values[n] == null ? "" : String(d.values[n]);
      const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (dates.indexOf(n) >= 0 && m) v = new Date(+m[1], +m[2] - 1, +m[3]);
      try {
        sh.getRange(found.row, c).setValue(v);
      } catch (e) {
        failed.push(n);
      }
    });
    return { row: found.row, added: found.added, failed: failed };
  } finally {
    lock.releaseLock();
  }
}

// ===== 合格者スプシの業種を、アプリの職種に合わせる（違う・空欄を直す。行は足さない） =====
// items: [{ kanji, kana, job, apply }]。名前（漢字かカナ）が合う人が複数いるときは応募日で絞る
function appPasserJobs_(items) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = appPasserSheet_();
    const head = appPasserHead_(sh);
    const col = (n) => head.indexOf(n) + 1;
    const c = { kanji: col("名前（漢字）"), kana: col("名前(カタカナ)"), job: col("業種"), apply: col("応募日") };
    if (!c.kanji || !c.job) throw new Error("見出しが見つかりません（名前（漢字）・業種）");
    const last = sh.getLastRow();
    const vals = sh.getRange(1, 1, last, head.length).getDisplayValues();
    const day = (v) => {
      const m = String(v || "").normalize("NFKC").match(/(\d{4})\D(\d{1,2})\D(\d{1,2})/);
      return m ? m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2) : "";
    };
    const byKanji = {}, byKana = {};
    items.forEach((it) => {
      const k = appPasserKey_(it.kanji), ka = appPasserKey_(it.kana);
      if (k) (byKanji[k] = byKanji[k] || []).push(it);
      if (ka) (byKana[ka] = byKana[ka] || []).push(it);
    });
    const jobs = vals.map((r) => [r[c.job - 1]]);
    const changed = [], filled = [], unknown = [];
    for (let i = 1; i < last; i++) {
      const r = vals[i];
      const k = appPasserKey_(r[c.kanji - 1]);
      const ka = c.kana ? appPasserKey_(r[c.kana - 1]) : "";
      if (!k && !ka) continue;
      let cand = (k && byKanji[k]) || (ka && byKana[ka]) || [];
      if (cand.length > 1 && c.apply) {
        const d = day(r[c.apply - 1]);
        const same = cand.filter((it) => day(it.apply) === d);
        if (same.length) cand = same;
      }
      const set = {};
      cand.forEach((it) => (set[it.job] = 1));
      const js = Object.keys(set);
      if (js.length !== 1) {
        if (!String(r[c.job - 1]).trim()) unknown.push(i + 1 + "行目 " + r[c.kanji - 1] + (js.length ? "（候補が複数）" : "（アプリにいない）"));
        continue;
      }
      const now = String(r[c.job - 1]).trim();
      if (now === js[0]) continue;
      jobs[i][0] = js[0];
      (now ? changed : filled).push(i + 1 + "行目 " + r[c.kanji - 1] + "：" + (now ? now + " → " : "") + js[0]);
    }
    if (changed.length || filled.length) sh.getRange(1, c.job, last, 1).setValues(jobs);
    return { 直した: changed.length, 埋めた: filled.length, 空欄のまま: unknown.length, 直した行: changed, 埋めた行: filled, 空欄のまま行: unknown };
  } finally {
    lock.releaseLock();
  }
}

// ===== 応募日の取り込み用：応募管理スプシと合格者スプシの「応募日・名前・カナ・電話」 =====
function appApplyDates_() {
  const tz = "Asia/Tokyo";
  const fmt = (v, d) => (v instanceof Date ? Utilities.formatDate(v, tz, "yyyy/M/d") : String(d || "").trim());
  const app = [];
  const sh = SpreadsheetApp.getActive().getSheetByName(APP_TAB);
  const C = appCols_(sh);
  const last = sh.getLastRow();
  if (last >= 2) {
    const vals = sh.getRange(1, 1, last, APP_WIDTH).getValues();
    const disp = sh.getRange(1, 1, last, APP_WIDTH).getDisplayValues();
    for (let r = 1; r < last; r++) {
      const d = disp[r];
      const date = fmt(vals[r][C.date - 1], d[C.date - 1]);
      if (!date || !(d[C.name - 1] || d[C.kana - 1] || d[C.phone - 1])) continue;
      app.push({ date: date, name: d[C.name - 1], kana: d[C.kana - 1], phone: d[C.phone - 1] });
    }
  }
  const passer = [];
  // 合格者スプシ（2026）と 合格者最新版（採用管理１〜６）の応募日
  const readPasser = (ps, old) => {
    const head = appPasserHead_(ps);
    const cDate = head.indexOf("応募日") + 1, cKanji = head.indexOf("名前（漢字）") + 1, cKana = head.indexOf("名前(カタカナ)") + 1;
    const pl = ps.getLastRow();
    if (!cDate || !cKanji || pl < 2) return;
    const vals = ps.getRange(1, 1, pl, head.length).getValues();
    const disp = ps.getRange(1, 1, pl, head.length).getDisplayValues();
    for (let r = 1; r < pl; r++) {
      const date = fmt(vals[r][cDate - 1], disp[r][cDate - 1]);
      if (!date || !disp[r][cKanji - 1]) continue;
      passer.push({ date: date, name: disp[r][cKanji - 1], kana: cKana ? disp[r][cKana - 1] : "", old: !!old });
    }
  };
  readPasser(appPasserSheet_());
  const old = SpreadsheetApp.openById(APP_PASSER_OLD_ID);
  for (const n of ["採用管理１", "採用管理２", "採用管理３", "採用管理４", "採用管理５", "採用管理６"]) {
    const sh = old.getSheetByName(n);
    if (sh) readPasser(sh, true);
  }
  return { app: app, passer: passer };
}

// 日報・月報用：応募管理（Antrace）と合格者スプシの行を返す。from（yyyy-MM-dd）より前の応募日の行は省く
// 応募日に年が書いていない（「12/10」だけ）ので、下の行（新しい）から上へたどって年を決める
//   一番下＝今年。上へ行って月が大きく戻ったら（1月→12月）前の年
function appYears_(vals, disp, col) {
  const tz = "Asia/Tokyo";
  const out = new Array(vals.length).fill("");
  const now = new Date();
  let y = Number(Utilities.formatDate(now, tz, "yyyy"));
  let m = Number(Utilities.formatDate(now, tz, "M"));
  for (let r = vals.length - 1; r >= 1; r--) {
    const v = vals[r][col];
    let yy = null, mm = null, dd = null;
    if (v instanceof Date) {
      yy = Number(Utilities.formatDate(v, tz, "yyyy"));
      mm = Number(Utilities.formatDate(v, tz, "M"));
      dd = Number(Utilities.formatDate(v, tz, "d"));
    } else {
      const t = String(disp[r][col] || "").normalize("NFKC").trim();
      let k = t.match(/^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/);
      if (k) {
        yy = +k[1]; mm = +k[2]; dd = +k[3];
      } else if ((k = t.match(/^(\d{1,2})[\/月](\d{1,2})/))) {
        mm = +k[1]; dd = +k[2];
        if (mm > m + 6) y -= 1; // 上へ行って 1月 → 12月 になった
        yy = y;
      }
    }
    if (!yy || !mm || !dd || mm > 12 || dd > 31) continue;
    y = yy;
    m = mm;
    out[r] = yy + "/" + ("0" + mm).slice(-2) + "/" + ("0" + dd).slice(-2);
  }
  return out;
}

// アプリで一次の結果を付けたら、応募管理のSTに書く（通過→〇、落ち→落ち、それ以外→〇・落ちを消す）。day があれば一次面談日も書く
// 電話番号→漢字→カナの順で、いちばん下（新しい）の行を探す。対象外・ブラックリスト・入社済みの行は変えない
// 応募管理で、電話→漢字→カナの順に下から探して行番号を返す（見つからなければ -1）
function appFindApplyRow_(disp, C, d) {
  const phone = appPhone_(d.phone), name = appName_(d.name_kanji), kana = appKata_(d.name_kana);
  const tests = [
    (r) => phone.length >= 10 && appPhone_(r[C.phone - 1]) === phone,
    (r) => name.length >= 2 && appName_(r[C.name - 1]) === name,
    (r) => kana.length >= 2 && appKata_(r[C.kana - 1]) === kana,
  ];
  for (const t of tests) for (let i = disp.length - 1; i >= 1; i--) if (t(disp[i])) return i + 1;
  return -1;
}
// 合格表の「対応拠点」を応募管理の「面接」（東京/大阪）に合わせる（応募日が直近90日の行だけ。毎朝の自動実行で呼ばれる）
function appSyncBases_() {
  try {
    const ash = SpreadsheetApp.getActive().getSheetByName(APP_TAB);
    const AC = appCols_(ash);
    if (ash.getLastRow() < 2) return [];
    const adisp = ash.getRange(1, 1, ash.getLastRow(), APP_WIDTH).getDisplayValues();
    const sh = appPasserSheet_();
    const head = appPasserHead_(sh);
    const col = (n) => head.indexOf(n) + 1;
    const c = { apply: col("応募日"), kanji: col("名前（漢字）"), kana: col("名前(カタカナ)"), base: col("対応拠点") };
    if (!c.kanji || !c.base) return [];
    const last = sh.getLastRow();
    const vals = sh.getRange(1, 1, last, head.length).getValues();
    const disp = sh.getRange(1, 1, last, head.length).getDisplayValues();
    const limit = new Date(Date.now() - 90 * 864e5);
    const changed = [];
    for (let i = 1; i < last; i++) {
      const name = String(disp[i][c.kanji - 1]).trim();
      if (!name) continue;
      // 応募日：日付ならそのまま、「12/6」のような文字は今年（未来なら去年）として読む
      let d = c.apply ? vals[i][c.apply - 1] : null;
      if (!(d instanceof Date)) {
        const m = String(disp[i][c.apply - 1] || "").normalize("NFKC").match(/^(?:(\d{4})\D)?(\d{1,2})\D(\d{1,2})/);
        if (!m) continue;
        const now = new Date();
        d = new Date(m[1] ? +m[1] : now.getFullYear(), +m[2] - 1, +m[3]);
        if (!m[1] && d > now) d.setFullYear(d.getFullYear() - 1);
      }
      if (d < limit) continue;
      const ar = appFindApplyRow_(adisp, AC, { name_kanji: name, name_kana: c.kana ? disp[i][c.kana - 1] : "" });
      const area = ar > 0 ? String(adisp[ar - 1][AC.area - 1] || "").trim() : "";
      if (!/^(東京|大阪)$/.test(area)) continue;
      if (area === String(disp[i][c.base - 1]).trim()) continue;
      sh.getRange(i + 1, c.base).setValue(area);
      changed.push(i + 1 + "行目 " + name + "：" + area);
    }
    return changed;
  } catch (e) {
    return ["エラー：" + e.message];
  }
}

// 応募管理の「面接」（東京/大阪）
function appApplyArea_(d) {
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(APP_TAB);
    const C = appCols_(sh);
    const last = sh.getLastRow();
    if (last < 2) return "";
    const disp = sh.getRange(1, 1, last, APP_WIDTH).getDisplayValues();
    const row = appFindApplyRow_(disp, C, d);
    const area = row > 0 ? String(disp[row - 1][C.area - 1] || "").trim() : "";
    return /^(東京|大阪)$/.test(area) ? area : "";
  } catch (e) {
    return "";
  }
}

function appFirstResult_(d) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(APP_TAB);
    const C = appCols_(sh);
    const last = sh.getLastRow();
    if (last < 2) return { error: "行がありません" };
    const disp = sh.getRange(1, 1, last, APP_WIDTH).getDisplayValues();
    const row = appFindApplyRow_(disp, C, d);
    if (row < 0) return { error: "応募管理に見つかりませんでした" };
    const cur = String(disp[row - 1][C.st - 1] || "").trim();
    if (/対象外|ブラックリスト|入社済/.test(cur)) return { row: row, st: cur, skipped: true };
    const st = d.result === "通過" ? "〇" : d.result === "落ち" ? "落ち" : /^(〇|○|落ち)$/.test(cur) ? "" : cur;
    if (st !== cur) sh.getRange(row, C.st).setValue(st);
    // 落ちの理由（落ち以外にしたら消す）
    if (C.reason) {
      const why = d.result === "落ち" ? String(d.reason || "").trim() : "";
      const old = String(disp[row - 1][C.reason - 1] || "").trim();
      if ((d.result === "落ち" ? why && why !== old : old && st !== "落ち")) sh.getRange(row, C.reason).setValue(why);
    }
    // 保留から通過にしたときは、一次面談日を通過にした日にする（日報はこの日で数える）
    if (d.result === "通過" && d.day && C.firstDay) sh.getRange(row, C.firstDay).setValue(String(d.day).replace(/-/g, "/"));
    return { row: row, st: st, day: d.result === "通過" && d.day ? d.day : undefined };
  } finally {
    lock.releaseLock();
  }
}

function appReportSheets_(from) {
  const fromKey = from ? from.replace(/-/g, "/") : "";
  const apply = [];
  const sh = SpreadsheetApp.getActive().getSheetByName(APP_TAB);
  const C = appCols_(sh);
  const last = sh.getLastRow();
  if (last >= 2) {
    const vals = sh.getRange(1, 1, last, APP_WIDTH).getValues();
    const disp = sh.getRange(1, 1, last, APP_WIDTH).getDisplayValues();
    const days = appYears_(vals, disp, C.date - 1);
    const firsts = appYears_(vals, disp, C.firstDay - 1);
    for (let r = 1; r < last; r++) {
      const d = disp[r];
      if (!days[r] || days[r] < fromKey || !(d[C.name - 1] || d[C.kana - 1])) continue;
      apply.push([days[r], d[C.source - 1], d[C.name - 1], d[C.kana - 1], d[C.gender - 1], d[C.age - 1], d[C.phone - 1], d[C.st - 1], d[C.area - 1], firsts[r]]);
    }
  }
  const passer = [];
  const ps = appPasserSheet_();
  const head = appPasserHead_(ps);
  const col = (n) => head.indexOf(n);
  const pl = ps.getLastRow();
  if (pl >= 2) {
    const vals = ps.getRange(1, 1, pl, head.length).getValues();
    const disp = ps.getRange(1, 1, pl, head.length).getDisplayValues();
    const keys = ["応募日", "名前（漢字）", "名前(カタカナ)", "性別", "年齢", "媒体名", "対応拠点", "実施/未実施", "対面/zoom", "OB結果", "クロ面結果", "スタート予定日", "フェーズ", "二次面接日", "OB者", "クロ面者", "合格連絡", "オリテ予定日", "入社前研修日", "リーダー紹介日", "社長面談予定日", "配属先拠点", "退社"].map(col);
    const days = appYears_(vals, disp, keys[0]);
    for (let r = 1; r < pl; r++) {
      const d = disp[r];
      if (!days[r] || days[r] < fromKey || !d[keys[1]]) continue;
      passer.push(keys.map((k, i) => (k < 0 ? "" : i === 0 ? days[r] : d[k])));
    }
  }
  return { apply: apply, passer: passer };
}

// 初回だけエディタで実行して、合格者スプシへのアクセスを許可する
function appPasserAuth() {
  const sh = appPasserSheet_();
  Logger.log("OK: " + sh.getName() + " " + sh.getLastRow() + "行");
}

// ===== 対応中：時節の10分前通知（1分おきにアプリへ知らせる） =====
const APP_URL = "https://recruit-system-two.vercel.app";

// 最初に1回だけ実行（1分おきのトリガーを作る）
function installCallTrigger() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "callPushTick")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("callPushTick").timeBased().everyMinutes(1).create();
}

function callPushTick() {
  const token = PropertiesService.getScriptProperties().getProperty("APP_TOKEN");
  UrlFetchApp.fetch(APP_URL + "/api/push/due", {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({ token: token }),
    muteHttpExceptions: true,
  });
}

// ===== TimeTree → 合格者スプシ：二次面接の結果で「実施/未実施」「クロ面結果」を埋める =====
// 1時間おきに自動。過去分もすべて見る。空欄のところだけ書く（手で入れた値は上書きしない）
//   アンクロ/クローズ → 実施/未実施＝「実施」、クロ面結果＝アンクロ/クローズ
//   来ず → 「未実施」　辞退・返信待ち・返信なし → 「実施前辞退」
//   検討・ステイ・保留 → 実施/未実施＝「実施」、クロ面結果＝その言葉（あとでクローズ/アンクロになったら書き換え）
// 最初に1回だけ「installTtSheetTrigger」を実行（すぐに1回目も走って過去分を埋めます）
function installTtSheetTrigger() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "ttSheetTick")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("ttSheetTick").timeBased().everyHours(1).create();
  ttSheetTick();
}

function ttSheetTick() {
  const token = PropertiesService.getScriptProperties().getProperty("APP_TOKEN");
  const res = UrlFetchApp.fetch(APP_URL + "/api/tt-results", {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({ token: token }),
    muteHttpExceptions: true,
  });
  const j = JSON.parse(res.getContentText() || "{}");
  if (j.error) throw new Error("TimeTree読み込み失敗: " + j.error);
  const r = appTtResults_(j.items || []);
  const x = appTtExtra_(j.extra || []);
  const o = appTtObs_(j.obs || []);
  Logger.log("書き込み " + (r.updated.length + x.updated.length + o.updated.length) + "件 / 対象の予定 " + ((j.items || []).length + (j.extra || []).length + (j.obs || []).length) + "件");
  r.updated.concat(x.updated, o.updated).forEach((u) => Logger.log(u));
  return r;
}

function appTtKey_(s) {
  return String(s || "")
    .normalize("NFKC")
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s　・･]/g, "");
}

function appTtResults_(items) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = appPasserSheet_();
    const last = sh.getLastRow();
    const width = Math.min(sh.getLastColumn(), 40);
    const head = sh.getRange(1, 1, 1, width).getDisplayValues()[0].map((h) => String(h).trim());
    const col = (n) => head.indexOf(n) + 1;
    const cKana = col("名前(カタカナ)"), cAge = col("年齢"), cDone = col("実施/未実施"), cClose = col("クロ面結果"), cMeet = col("対面/zoom"), cApply = col("応募日"), cKanji = col("名前（漢字）");
    if (!cKana || !cDone || !cClose) throw new Error("見出しが見つかりません（名前(カタカナ)・実施/未実施・クロ面結果）");
    const vals = sh.getRange(1, 1, last, width).getDisplayValues();
    // スプシのカタカナ名（4文字以上）
    const rows = [];
    for (let i = 1; i < last; i++) {
      const k0 = appTtKey_(vals[i][cKana - 1]);
      const j0 = cKanji ? appTtKey_(vals[i][cKanji - 1]) : "";
      const k = k0.length >= 4 && /^[ァ-ヶー]+$/.test(k0) ? k0 : "";
      const j = j0.length >= 3 && !/^[ァ-ヶー]+$/.test(j0) ? j0 : ""; // 漢字の名前（タイトルが漢字のとき用）
      if (k || j) rows.push({ row: i + 1, k: k, j: j, age: cAge ? String(vals[i][cAge - 1]).trim() : "", apply: appApplyMs_(vals[i][cApply - 1]) });
    }
    // 予定のタイトルに名前が入っている行を探す（一番長く一致した名前。同じなら年齢で絞る。決まらなければ飛ばす）
    const latest = {}; // 行 → 一番新しい予定の結果
    items.forEach((it) => {
      const t = appTtKey_(it.title);
      const len = (r) => Math.max(r.k && t.indexOf(r.k) >= 0 ? r.k.length : 0, r.j && t.indexOf(r.j) >= 0 ? r.j.length : 0);
      let c = rows.filter((r) => len(r) > 0 && appTtInWindow_(r.apply, it.start));
      if (!c.length) return;
      const L = Math.max.apply(null, c.map(len));
      c = c.filter((r) => len(r) === L);
      const m = String(it.title || "").normalize("NFKC").match(/(\d{2})/);
      if (c.length > 1 && m) {
        const byAge = c.filter((r) => r.age === m[1]);
        if (byAge.length) c = byAge;
      }
      if (c.length !== 1) return;
      latest[c[0].row] = it; // 古い順に来るので、最後が一番新しい
    });
    const J = { アンクロ: "実施", クローズ: "実施", 来ず: "未実施", 辞退: "実施前辞退", 検討: "実施", ステイ: "実施", 保留: "実施" };
    const PENDING = ["検討", "ステイ", "保留"]; // 結果待ち。あとでクローズ/アンクロが来たら書き換える
    const updated = [];
    Object.keys(latest).forEach((row) => {
      const it = latest[row];
      const i = Number(row) - 1;
      const notes = [];
      if (!String(vals[i][cDone - 1]).trim() && J[it.result]) {
        if (appTtSet_(sh, Number(row), cDone, J[it.result]))
          notes.push("実施/未実施=" + J[it.result]);
      }
      const curO = String(vals[i][cClose - 1]).trim();
      if (it.result !== "来ず" && it.result !== "辞退" && (!curO || (PENDING.indexOf(curO) >= 0 && curO !== it.result))) {
        if (appTtSet_(sh, Number(row), cClose, it.result))
          notes.push("クロ面結果=" + it.result);
      }
      if (cMeet && it.meet && !String(vals[i][cMeet - 1]).trim()) {
        if (appTtSet_(sh, Number(row), cMeet, it.meet))
          notes.push("対面/zoom=" + it.meet);
      }
      if (notes.length) updated.push(row + "行目 " + vals[i][cKana - 1] + "：" + notes.join(" / ") + "（" + it.title + "）");
    });
    return { updated: updated };
  } finally {
    lock.releaseLock();
  }
}

// ===== TimeTree → 合格者スプシ：OB者（LINEの振り分けから。空欄だけ） =====
function appTtObs_(obs) {
  if (!obs.length) return { updated: [] };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = appPasserSheet_();
    const last = sh.getLastRow();
    const width = Math.min(sh.getLastColumn(), 40);
    const head = sh.getRange(1, 1, 1, width).getDisplayValues()[0].map((h) => String(h).trim());
    const col = (n) => head.indexOf(n) + 1;
    const cKana = col("名前(カタカナ)"), cAge = col("年齢"), cOb = col("OB者"), cApply = col("応募日"), cKanji = col("名前（漢字）");
    if (!cKana || !cOb) throw new Error("見出しが見つかりません（名前(カタカナ)・OB者）");
    const vals = sh.getRange(1, 1, last, width).getDisplayValues();
    const rows = [];
    for (let i = 1; i < last; i++) {
      const k0 = appTtKey_(vals[i][cKana - 1]);
      const j0 = cKanji ? appTtKey_(vals[i][cKanji - 1]) : "";
      const k = k0.length >= 4 && /^[ァ-ヶー]+$/.test(k0) ? k0 : "";
      const j = j0.length >= 3 && !/^[ァ-ヶー]+$/.test(j0) ? j0 : "";
      if (k || j) rows.push({ row: i + 1, k: k, j: j, age: cAge ? String(vals[i][cAge - 1]).trim() : "", apply: appApplyMs_(vals[i][cApply - 1]) });
    }
    const latest = {};
    obs.forEach((it) => {
      const t = appTtKey_(it.title);
      const len = (r) => Math.max(r.k && t.indexOf(r.k) >= 0 ? r.k.length : 0, r.j && t.indexOf(r.j) >= 0 ? r.j.length : 0);
      let c = rows.filter((r) => len(r) > 0 && appTtInWindow_(r.apply, it.start));
      if (!c.length) return;
      const L = Math.max.apply(null, c.map(len));
      c = c.filter((r) => len(r) === L);
      const m = String(it.title || "").normalize("NFKC").match(/(\d{2})/);
      if (c.length > 1 && m) {
        const byAge = c.filter((r) => r.age === m[1]);
        if (byAge.length) c = byAge;
      }
      if (c.length !== 1) return;
      latest[c[0].row] = it;
    });
    const updated = [];
    Object.keys(latest).forEach((row) => {
      const it = latest[row];
      const i = Number(row) - 1;
      if (String(vals[i][cOb - 1]).trim()) return;
      if (appTtSet_(sh, Number(row), cOb, it.ob)) updated.push(row + "行目 " + vals[i][cKana - 1] + "：OB者=" + it.ob + "（" + it.title + "）");
    });
    return { updated: updated };
  } finally {
    lock.releaseLock();
  }
}

// ===== TimeTree → 合格者スプシ：合格連絡・オリテ・スタート（空欄だけ） =====
//   「合格連絡済 〇〇」→ 合格連絡＝〇　「オリテ 〇〇」→ オリテ＝日付（一番早いもの）　「〇〇スタート 〇〇」→ スタート＝スタート
//   名前はタイトルとメモの「名前:」から探す。オリテの「スガさん」のように短い名前は、
//   カナがその名字で始まり・クロ面結果がクローズ・オリテが空欄・応募日がオリテの120日前〜当日 の人が1人だけのときだけ書く
function appTtExtra_(extra) {
  if (!extra.length) return { updated: [] };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = appPasserSheet_();
    const last = sh.getLastRow();
    const width = Math.min(sh.getLastColumn(), 40);
    const head = sh.getRange(1, 1, 1, width).getDisplayValues()[0].map((h) => String(h).trim());
    const col = (n) => head.indexOf(n) + 1;
    const c = { kanji: col("名前（漢字）"), kana: col("名前(カタカナ)"), age: col("年齢"), apply: col("応募日"), close: col("クロ面結果"), pass: col("合格連絡"), orite: col("オリテ予定日") || col("オリテ"), start: col("フェーズ") || col("スタート") };
    if (!c.kana || !c.pass || !c.orite || !c.start) throw new Error("見出しが見つかりません（名前(カタカナ)・合格連絡・オリテ・スタート）");
    const vals = sh.getRange(1, 1, last, width).getDisplayValues();
    const rows = [];
    for (let i = 1; i < last; i++) {
      const k = appTtKey_(vals[i][c.kana - 1]);
      const j = c.kanji ? appTtKey_(vals[i][c.kanji - 1]) : "";
      rows.push({ row: i + 1, i: i, k: /^[ァ-ヶー]{4,}$/.test(k) ? k : "", j: j.length >= 3 && !/^[ァ-ヶー]+$/.test(j) ? j : "", age: c.age ? String(vals[i][c.age - 1]).trim() : "", apply: c.apply ? appApplyMs_(vals[i][c.apply - 1]) : null });
    }
    const target = { pass: c.pass, orite: c.orite, start: c.start };
    const label = { pass: "合格連絡", orite: "オリテ", start: "スタート" };
    const updated = [];
    const done = {}; // 同じ実行で書いたセル
    extra.forEach((it) => {
      const colN = target[it.kind];
      const t = appTtKey_(it.title + " " + (it.name || ""));
      let cand = rows.filter((r) => ((r.k && t.indexOf(r.k) >= 0) || (r.j && t.indexOf(r.j) >= 0)) && appTtInWindow_(r.apply, it.start));
      if (cand.length) {
        const len = (r) => Math.max(r.k && t.indexOf(r.k) >= 0 ? r.k.length : 0, r.j && t.indexOf(r.j) >= 0 ? r.j.length : 0);
        const L = Math.max.apply(null, cand.map(len));
        cand = cand.filter((r) => len(r) === L);
        const m = String(it.title || "").normalize("NFKC").match(/[(（](\d{2})[)）]/);
        if (cand.length > 1 && m) {
          const byAge = cand.filter((r) => r.age === m[1]);
          if (byAge.length) cand = byAge;
        }
        if (cand.length > 1) cand = cand.filter((r) => !String(vals[r.i][colN - 1]).trim() && !done[r.row + ":" + colN]);
      } else if (it.kind === "orite" && c.close) {
        // 短い名前（例：スガさん）
        const tok = (appTtKey_(it.title).match(/[ァ-ヶー]+/g) || [])
          .map((x) => x.replace(/^オリテ/, "").replace(/サン$/, ""))
          .filter((x) => x.length >= 2)[0];
        if (!tok) return;
        cand = rows.filter((r) => r.k.indexOf(tok) === 0 && String(vals[r.i][c.close - 1]).trim() === "クローズ" && !String(vals[r.i][colN - 1]).trim() && !done[r.row + ":" + colN] && r.apply && r.apply <= it.start && r.apply >= it.start - 120 * 864e5);
      }
      if (cand.length !== 1) return;
      const r = cand[0];
      const key = r.row + ":" + colN;
      if (done[key] || String(vals[r.i][colN - 1]).trim()) return;
      const v = it.kind === "pass" ? "〇" : it.kind === "orite" ? it.date : "スタート";
      if (!appTtSet_(sh, r.row, colN, v)) return;
      done[key] = true;
      updated.push(r.row + "行目 " + vals[r.i][c.kana - 1] + "：" + label[it.kind] + "=" + v + "（" + it.title + "）");
    });
    return { updated: updated };
  } finally {
    lock.releaseLock();
  }
}

// 応募日（2026/01/26 の形）→ ミリ秒。年が無い・読めないときは null
function appApplyMs_(v) {
  const m = String(v || "").match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null;
}
// 予定が応募日の前日〜1年後に入っているか（同じ名前の別の時期の人を拾わないため）。応募日が読めない行は対象外
function appTtInWindow_(apply, start) {
  return apply !== null && start >= apply - 864e5 && start <= apply + 365 * 864e5;
}

// 1セル書く。入力規則などで書けなければ飛ばして続ける（1件のせいで全体が止まらないように）
function appTtSet_(sh, row, col, v) {
  try {
    sh.getRange(row, col).setValue(v);
    SpreadsheetApp.flush();
    return true;
  } catch (e) {
    Logger.log(row + "行目 " + col + "列目に「" + v + "」を書けませんでした：" + e.message);
    return false;
  }
}


// ===== 職の書き直し：アプリで省略して追記した「SNS」を、求人の正式な職種名に直す =====
// items: [{ phone, kana, job }]。電話（なければカナ）が合い、職が「SNS」の行だけ書き換える
function appSetJob_(items) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(APP_TAB);
    const head = sh.getRange(1, 1, 1, APP_WIDTH).getDisplayValues()[0];
    const C = appCols_(sh, head);
    const last = sh.getLastRow();
    if (last < 2) return { updated: [] };
    const jobs = sh.getRange(1, C.job, last, 1).getDisplayValues();
    const kanas = sh.getRange(1, C.kana, last, 1).getDisplayValues();
    const phones = sh.getRange(1, C.phone, last, 1).getDisplayValues();
    const updated = [];
    items.forEach((it) => {
      const ph = appPhone_(it.phone), ka = appKata_(it.kana), job = String(it.job || "").trim();
      if (!job || (!ph && !ka)) return;
      for (let r = 1; r < last; r++) {
        if (String(jobs[r][0]).trim() !== "SNS") continue;
        const hit = ph ? appPhone_(phones[r][0]) === ph : appKata_(kanas[r][0]) === ka;
        if (!hit) continue;
        sh.getRange(r + 1, C.job).setValue(job);
        jobs[r][0] = job;
        updated.push({ row: r + 1, kana: kanas[r][0], job: job });
      }
    });
    SpreadsheetApp.flush();
    return { updated: updated };
  } finally {
    lock.releaseLock();
  }
}


// ===== 一次落ちの取り込み用：STが「落ち」の行を返す（アプリ側で、まだいない人だけ追加する） =====
function appFallen_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(APP_TAB);
  const C = appCols_(sh);
  const last = sh.getLastRow();
  if (last < 2) return { rows: [] };
  const vals = sh.getRange(1, 1, last, APP_WIDTH).getValues();
  const disp = sh.getRange(1, 1, last, APP_WIDTH).getDisplayValues();
  const tz = "Asia/Tokyo";
  const rows = [];
  for (let r = 1; r < last; r++) {
    const d = disp[r];
    if (String(d[C.st - 1]).trim() !== "落ち") continue;
    const dv = vals[r][C.date - 1];
    rows.push({
      row: r + 1,
      apply_date: dv instanceof Date ? Utilities.formatDate(dv, tz, "yyyy/M/d") : String(d[C.date - 1]),
      source: d[C.source - 1],
      job: d[C.job - 1],
      name: d[C.name - 1],
      kana: d[C.kana - 1],
      gender: d[C.gender - 1],
      age: d[C.age - 1],
      phone: d[C.phone - 1],
      staff: d[C.staff - 1],
      area: d[C.area - 1],
      residence: d[C.residence - 1],
      memo: d[C.memo - 1],
    });
  }
  return { rows: rows };
}

// ===== ガイズマスタ／ブラックリスト（中継スプシ：IMPORTRANGEで元を取り込んだもの）を読む =====
// 見出しで判別：「ガイズコード」があるタブ＝ガイズマスタ、「ブラックリスト対象者」があるタブ＝ブラックリスト
const APP_GUYS_ID = "11iCsUD937B3FFQIcGxpRrhi3QwdwrtV7ICeRqyMRkkY";
function appGuys_() {
  const ss = SpreadsheetApp.openById(APP_GUYS_ID);
  const master = [], black = [];
  ss.getSheets().forEach((sh) => {
    const v = sh.getDataRange().getDisplayValues();
    const top = v.slice(0, 5);
    const headRow = (re) => top.findIndex((r) => r.some((c) => re.test(String(c))));
    const colIn = (rows, re) => {
      for (const r of rows) {
        const i = r.findIndex((c) => re.test(String(c).trim()));
        if (i >= 0) return i;
      }
      return -1;
    };
    if (headRow(/ガイズコード/) >= 0) {
      const c = {
        code: colIn(top, /^ガイズコード$/),
        status: colIn(top, /^ステータス$/),
        pos: colIn(top, /^ポジション$/),
        name: colIn(top, /^姓名$/),
        last: colIn(top, /^性$|^姓$/),
        first: colIn(top, /^名$/),
        joined: colIn(top, /^入社日$/),
        old: colIn(top, /^旧氏名$/),
        left: colIn(top, /^退職日$/),
        office: colIn(top, /^オフィス名$/),
        project: colIn(top, /^稼働中案件$/),
      };
      const g = (r, i) => (i >= 0 ? String(r[i] || "").trim() : "");
      v.forEach((r) => {
        if (!/^GU/i.test(g(r, c.code))) return;
        const name = g(r, c.name) || g(r, c.last) + g(r, c.first);
        if (!name && !g(r, c.old)) return;
        master.push([name, g(r, c.old), g(r, c.status), g(r, c.pos), g(r, c.joined), g(r, c.left), g(r, c.code), g(r, c.office), g(r, c.project)]);
      });
    } else {
      const h = headRow(/ブラックリスト対象者/);
      if (h < 0) return;
      const head = v[h];
      const col = (re) => head.findIndex((x) => re.test(String(x)));
      const c = {
        date: col(/タイムスタンプ/),
        writer: col(/記入者/),
        last: col(/苗字・漢字/),
        first: col(/名前・漢字/),
        lastKana: col(/苗字・フリガナ/),
        firstKana: col(/名前・フリガナ/),
        phone: col(/電話/),
        age: col(/年齢/),
        media: col(/^媒体名/),
        status: col(/ブラックステータス/),
        reason: col(/ブラック理由\(/),
        detail: col(/詳細/),
      };
      const g = (r, i) => (i >= 0 ? String(r[i] || "").trim() : "");
      v.slice(h + 1).forEach((r) => {
        const row = [g(r, c.last), g(r, c.first), g(r, c.lastKana), g(r, c.firstKana), g(r, c.phone), g(r, c.age), g(r, c.media), g(r, c.status), g(r, c.reason), g(r, c.detail), g(r, c.writer), g(r, c.date)];
        if (row[0] || row[1] || row[2] || row[3] || row[4]) black.push(row);
      });
    }
  });
  return { master: master, black: black };
}
