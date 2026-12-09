// ===== TimeTree → 合格者スプシ：二次面接の結果で「実施/未実施」「クロ面結果」を埋める =====
// 1時間おきに自動。過去分もすべて見る。空欄のところだけ書く（手で入れた値は上書きしない）
//   アンクロ/クローズ → 実施/未実施＝「実施」、クロ面結果＝アンクロ/クローズ
//   面接した予定（アンクロ/クローズ）のタイトル・メモに Zoom があれば 対面/zoom＝「zoom」、なければ「対面」（空欄だけ）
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
    const c = { kanji: col("名前（漢字）"), kana: col("名前(カタカナ)"), age: col("年齢"), apply: col("応募日"), close: col("クロ面結果"), pass: col("合格連絡"), orite: col("オリテ"), start: col("スタート") };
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
