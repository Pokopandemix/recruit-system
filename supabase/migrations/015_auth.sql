-- ログインした人だけがデータを読み書きできるようにする（ログイン機能を本番に入れて、ログインできるのを確かめてから実行）
drop policy if exists "allow all applicants" on applicants;
drop policy if exists "allow all status_history" on status_history;
drop policy if exists "allow all calls" on calls;
drop policy if exists "allow all push_subs" on push_subs;

drop policy if exists "signed in applicants" on applicants;
drop policy if exists "signed in status_history" on status_history;
drop policy if exists "signed in calls" on calls;
drop policy if exists "signed in push_subs" on push_subs;

create policy "signed in applicants" on applicants for all to authenticated using (true) with check (true);
create policy "signed in status_history" on status_history for all to authenticated using (true) with check (true);
create policy "signed in calls" on calls for all to authenticated using (true) with check (true);
create policy "signed in push_subs" on push_subs for all to authenticated using (true) with check (true);
