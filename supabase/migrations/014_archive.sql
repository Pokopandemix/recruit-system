-- 応募管理から外す（アーカイブ）
alter table applicants add column if not exists archived_at timestamptz;
