-- 応募管理：会社名・求人の職種名・現在
alter table applicants add column if not exists company text;
alter table applicants add column if not exists job_title text;
alter table applicants add column if not exists current_status text;
