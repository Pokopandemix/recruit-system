/**
 * 採用管理アプリ → スプレッドシート 同期（読み取り専用でシートに書き出す）
 * - 書き込むのは「アプリ連携」タブだけ。他のタブには一切触れません。
 * - 初回: 関数「setup」を実行 → 権限を許可（5分ごとの自動同期が入ります）
 * - 手動: メニュー「採用アプリ」→「今すぐ同期」
 */
const SUPABASE_URL = "https://oobbcfkokbyrvtegcpqo.supabase.co";
const SUPABASE_KEY = "sb_publishable_4NBlDsy92hC4ehK4oJ-ptw_yU5itPKS"; // 公開用キー
const SHEET_NAME = "アプリ連携";

const STEPS = [
  ["pass_first", "一次通過"],
  ["visited", "来社"],
  ["hired", "採用"],
  ["pass_notified", "合格連絡"],
  ["orientation_done", "オリテ"],
  ["ceo_done", "社長面談"],
  ["started", "スタート"],
];

const COLUMNS = [
  ["location", "大阪or東京"],
  ["name_kanji", "名前（漢字）"],
  ["name_kana", "名前（カタカナ）"],
  ["age", "年齢"],
  ["phone", "電話番号"],
  ["address", "住所"],
  ["email", "メールアドレス"],
  ["source", "応募媒体"],
  ["desired_job", "希望職種"],
  ["days_per_week", "週の勤務日数"],
  ["job", "職歴"],
  ["start_available", "スタート可能日"],
  ["second_interview_at", "二次面接日時"],
  ["visit_at", "来社日時"],
  // ② 二次面接ヒアリング
  ["h2_days", "二次:勤務日数"],
  ["h2_start", "二次:希望スタート日"],
  ["h2_location", "二次:希望勤務地"],
  ["h2_result", "二次:結果"],
  ["h2_direct", "二次:ダイレクト"],
  ["h2_parent", "二次:親反対"],
  ["h2_money", "二次:金ネガ"],
  ["h2_health", "二次:健康確認"],
  ["h2_rent", "二次:家賃補助"],
  ["h2_note", "二次:その他"],
  // ③ 合格連絡ヒアリング
  ["start_date", "スタート日"],
  ["orientation", "オリテ日"],
  ["ceo_meeting", "社長面談日"],
  ["thanks", "感謝"],
  ["pass_note", "合格連絡:その他"],
  ...STEPS,
  ["stage", "現在ステータス"],
  ["active", "脱落"],
  ["end_type", "不採用"],
  ["hold_since", "保留"],
  ["dropout_reason", "脱落・不採用理由"],
  ["memo", "メモ"],
  ["updated_at", "更新日時"],
];
const STEP_KEYS = STEPS.map((s) => s[0]);

// 最初の未チェックの段階「◯◯前」。全部チェック済みなら「スタート後」
function dropoutPhase_(r) {
  const i = STEPS.findIndex(([k]) => !r[k]);
  return i === -1 ? STEPS[STEPS.length - 1][1] + "後" : STEPS[i][1] + "前";
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu("採用アプリ").addItem("今すぐ同期", "syncFromApp").addToUi();
}

function setup() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "syncFromApp")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("syncFromApp").timeBased().everyMinutes(5).create();
  syncFromApp();
}

function fetchAll_() {
  const select = COLUMNS.map((c) => c[0]).join(",");
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const url =
      SUPABASE_URL + "/rest/v1/applicants?select=" + select +
      "&order=updated_at.desc&limit=1000&offset=" + offset;
    const res = UrlFetchApp.fetch(url, {
      headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY },
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() !== 200) throw new Error("取得失敗: " + res.getContentText());
    const page = JSON.parse(res.getContentText());
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

function syncFromApp() {
  const data = fetchAll_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);

  const values = [COLUMNS.map((c) => c[1])];
  data.forEach((r) => {
    values.push(
      COLUMNS.map(([k]) => {
        const v = r[k];
        if (STEP_KEYS.includes(k)) return v ? "✓" : "";
        // 脱落／不採用の列に「◯◯前」を入れる（end_type が空なら脱落扱い）
        const ng = r.end_type === "不採用";
        if (k === "active") return r.active === false && !ng ? dropoutPhase_(r) : "";
        if (k === "end_type") return r.active === false && ng ? dropoutPhase_(r) : "";
        if (k === "hold_since") return r.active !== false && v ? dropoutPhase_(r) : ""; // 保留中なら「◯◯前」
        if (k === "updated_at") return v ? new Date(v) : "";
        return v == null ? "" : String(v);
      })
    );
  });

  sh.clearContents();
  sh.getRange(1, 1, values.length, COLUMNS.length).setNumberFormat("@");
  const upd = COLUMNS.length; // 更新日時列は日時表示
  sh.getRange(2, upd, Math.max(values.length - 1, 1), 1).setNumberFormat("yyyy/MM/dd HH:mm");
  sh.getRange(1, 1, values.length, COLUMNS.length).setValues(values);
  // 改行入りメモで行が伸びないよう、折り返さず高さを固定
  sh.getRange(1, 1, values.length, COLUMNS.length).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  sh.setRowHeightsForced(1, values.length, 21);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, COLUMNS.length).setFontWeight("bold");
}
