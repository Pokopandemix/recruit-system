// ===== TimeTree → 合格者スプシ：二次面接の結果で「実施/未実施」「クロ面結果」を埋める =====
// 1時間おきに自動。過去分もすべて見る。空欄のところだけ書く（手で入れた値は上書きしない）
//   アンクロ/クローズ → 実施/未実施＝「実施」、クロ面結果＝アンクロ/クローズ
//   面接した予定（アンクロ/クローズ）のタイトル・メモに Zoom があれば 対面/zoom＝「zoom」、なければ「対面」（空欄だけ）
//   来ず → 「未実施」　辞退 → 「実施前辞退」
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
  Logger.log("書き込み " + r.updated.length + "件 / 対象の予定 " + (j.items || []).length + "件");
  r.updated.forEach((u) => Logger.log(u));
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
    const cKana = col("名前(カタカナ)"), cAge = col("年齢"), cDone = col("実施/未実施"), cClose = col("クロ面結果"), cMeet = col("対面/zoom");
    if (!cKana || !cDone || !cClose) throw new Error("見出しが見つかりません（名前(カタカナ)・実施/未実施・クロ面結果）");
    const vals = sh.getRange(1, 1, last, width).getDisplayValues();
    // スプシのカタカナ名（4文字以上）
    const rows = [];
    for (let i = 1; i < last; i++) {
      const k = appTtKey_(vals[i][cKana - 1]);
      if (k.length >= 4 && /^[ァ-ヶー]+$/.test(k)) rows.push({ row: i + 1, k: k, age: cAge ? String(vals[i][cAge - 1]).trim() : "" });
    }
    // 予定のタイトルに名前が入っている行を探す（一番長く一致した名前。同じなら年齢で絞る。決まらなければ飛ばす）
    const latest = {}; // 行 → 一番新しい予定の結果
    items.forEach((it) => {
      const t = appTtKey_(it.title);
      let c = rows.filter((r) => t.indexOf(r.k) >= 0);
      if (!c.length) return;
      const L = Math.max.apply(null, c.map((r) => r.k.length));
      c = c.filter((r) => r.k.length === L);
      const m = String(it.title || "").normalize("NFKC").match(/(\d{2})/);
      if (c.length > 1 && m) {
        const byAge = c.filter((r) => r.age === m[1]);
        if (byAge.length) c = byAge;
      }
      if (c.length !== 1) return;
      latest[c[0].row] = it; // 古い順に来るので、最後が一番新しい
    });
    const J = { アンクロ: "実施", クローズ: "実施", 来ず: "未実施", 辞退: "実施前辞退" };
    const updated = [];
    Object.keys(latest).forEach((row) => {
      const it = latest[row];
      const i = Number(row) - 1;
      const notes = [];
      if (!String(vals[i][cDone - 1]).trim() && J[it.result]) {
        sh.getRange(Number(row), cDone).setValue(J[it.result]);
        notes.push("実施/未実施=" + J[it.result]);
      }
      if ((it.result === "アンクロ" || it.result === "クローズ") && !String(vals[i][cClose - 1]).trim()) {
        sh.getRange(Number(row), cClose).setValue(it.result);
        notes.push("クロ面結果=" + it.result);
      }
      if (cMeet && it.meet && !String(vals[i][cMeet - 1]).trim()) {
        sh.getRange(Number(row), cMeet).setValue(it.meet);
        notes.push("対面/zoom=" + it.meet);
      }
      if (notes.length) updated.push(row + "行目 " + vals[i][cKana - 1] + "：" + notes.join(" / ") + "（" + it.title + "）");
    });
    return { updated: updated };
  } finally {
    lock.releaseLock();
  }
}
