-- 対応中（コール管理）
alter table applicants add column if not exists in_call boolean not null default false; -- 対応中タブに出す
alter table applicants add column if not exists next_call_at timestamptz;   -- 時節（次にかける日時）
alter table applicants add column if not exists call_notified_at timestamptz; -- 10分前通知を送った
alter table applicants add column if not exists sms_talked boolean not null default false; -- SMSでやり取りした
alter table applicants add column if not exists first_at timestamptz;       -- 一次の日時

-- コール履歴
create table if not exists calls (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references applicants(id) on delete cascade,
  at timestamptz not null default now(),
  result text not null, -- 留守 / 時節 / 繋がった / SMS / 対象外
  memo text
);
create index if not exists calls_applicant on calls(applicant_id, at desc);
alter table calls enable row level security;
drop policy if exists "allow all calls" on calls;
create policy "allow all calls" on calls for all using (true) with check (true);

-- 通知の送り先（スマホ）
create table if not exists push_subs (
  endpoint text primary key,
  sub jsonb not null,
  created_at timestamptz not null default now()
);
alter table push_subs enable row level security;
drop policy if exists "allow all push_subs" on push_subs;
create policy "allow all push_subs" on push_subs for all using (true) with check (true);

-- 応募管理アプリで入れた、まだ応募段階の人を対応中に
update applicants set in_call = true
where active and coalesce(stage, '応募') = '応募' and sources like '%応募管理アプリ%';
