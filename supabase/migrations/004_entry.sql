-- 応募管理用の項目
alter table applicants add column if not exists other_applications text; -- 他社応募
alter table applicants add column if not exists visit_at text;           -- 来社日時
alter table applicants add column if not exists impression text;         -- 感想
alter table applicants add column if not exists apply_date text;         -- 応募日
