-- 要確認の理由（null＝なし）
alter table applicants add column if not exists check_reason text;
