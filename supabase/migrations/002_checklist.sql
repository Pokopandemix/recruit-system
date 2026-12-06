-- ============================================================
-- 002: 進捗チェック（7段階）と基本情報項目の追加
-- 既存データは消えません。何度実行しても安全です。
-- ============================================================

-- 1) 列を追加
alter table applicants add column if not exists address text;              -- 住所
alter table applicants add column if not exists email text;                -- メールアドレス
alter table applicants add column if not exists second_interview_at text;  -- 二次面接日時
alter table applicants add column if not exists pass_first boolean not null default false;       -- 一次通過
alter table applicants add column if not exists visited boolean not null default false;          -- 来社
alter table applicants add column if not exists hired boolean not null default false;            -- 採用
alter table applicants add column if not exists pass_notified boolean not null default false;    -- 合格連絡
alter table applicants add column if not exists orientation_done boolean not null default false; -- オリテ
alter table applicants add column if not exists ceo_done boolean not null default false;         -- 社長面談
alter table applicants add column if not exists started boolean not null default false;          -- スタート

-- 2) 既存データからチェックを埋める（履歴が大量に残らないようトリガーを一時停止）
alter table applicants disable trigger trg_stage_change;
alter table applicants disable trigger trg_touch_updated;

update applicants set
  started          = (coalesce(start,'') = 'スタート' or coalesce(resign,'') <> ''),
  ceo_done         = coalesce(ceo_meeting,'') ~ '[0-9]',
  orientation_done = coalesce(orientation,'') ~ '[0-9]',
  pass_notified    = coalesce(pass_contact,'') = '〇',
  hired            = coalesce(close_result,'') = 'クローズ',
  visited          = coalesce(interview_done,'') = '実施',
  pass_first       = coalesce(setup_date,'') ~ '[0-9]' or coalesce(interview_done,'') <> '',
  second_interview_at = coalesce(second_interview_at, setup_date);

-- 後ろの段階が済んでいれば手前も済みにする
update applicants set ceo_done = true         where started;
update applicants set orientation_done = true where ceo_done;
update applicants set pass_notified = true    where orientation_done;
update applicants set hired = true            where pass_notified;
update applicants set visited = true          where hired;
update applicants set pass_first = true       where visited;

-- 現在のステータス＝一番先まで進んだチェック
update applicants set stage = case
  when started          then 'スタート'
  when ceo_done         then '社長面談'
  when orientation_done then 'オリテ'
  when pass_notified    then '合格連絡'
  when hired            then '採用'
  when visited          then '来社'
  when pass_first       then '一次通過'
  else '応募' end;

alter table applicants enable trigger trg_stage_change;
alter table applicants enable trigger trg_touch_updated;
