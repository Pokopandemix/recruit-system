-- 日報・月報：確認事項への回答・作成履歴・集計の設定（既存データは変更しない）
create table if not exists report_answers (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references applicants(id) on delete cascade,
  kind text not null,      -- first / first_reason / obset / ob / ob_conflict / start / apply
  ref text not null default '', -- 対象日（YYYY-MM-DD）など
  answer text not null,
  note text,
  fp text not null default '', -- 回答したときの元データ（変わったら再確認）
  by_name text,
  created_at timestamptz not null default now(),
  unique (applicant_id, kind, ref)
);
create table if not exists report_runs (
  id uuid primary key default gen_random_uuid(),
  target_date date not null,
  created_at timestamptz not null default now(),
  status text not null,    -- 作成完了 / 確認待ち / 取得エラー
  pending int not null default 0,
  daily text,
  monthly text,
  summary jsonb,
  rule_version text,
  auto boolean not null default false,
  error text
);
create index if not exists report_runs_date on report_runs(target_date, created_at desc);
create table if not exists report_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table report_answers enable row level security;
alter table report_runs enable row level security;
alter table report_settings enable row level security;
drop policy if exists "signed in report_answers" on report_answers;
drop policy if exists "signed in report_runs" on report_runs;
drop policy if exists "signed in report_settings" on report_settings;
create policy "signed in report_answers" on report_answers for all to authenticated using (true) with check (true);
create policy "signed in report_runs" on report_runs for all to authenticated using (true) with check (true);
create policy "signed in report_settings" on report_settings for all to authenticated using (true) with check (true);
