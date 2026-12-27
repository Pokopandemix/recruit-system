-- リーダー：応募者は全員見られる。編集できるのは OB者 が自分（自分の名前・表記ゆれ）の人だけ
-- リーダー以外（管理者・スタッフ）は今まで通り全員を編集できる
-- 自分の名前と表記ゆれはアカウントの app_metadata.staff_names に入っている（アプリのアカウント画面で設定）
create or replace function public.is_leader() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'leader'
$$;

create or replace function public.my_applicant(ob text) returns boolean
language sql stable as $$
  select not public.is_leader()
    or regexp_replace(normalize(coalesce(ob, ''), NFKC), '\s', '', 'g')
       in (select jsonb_array_elements_text(coalesce(auth.jwt() -> 'app_metadata' -> 'staff_names', '[]'::jsonb)))
$$;

drop policy if exists "signed in applicants" on applicants;
drop policy if exists "applicants read" on applicants;
drop policy if exists "applicants insert" on applicants;
drop policy if exists "applicants update" on applicants;
drop policy if exists "applicants delete" on applicants;

create policy "applicants read" on applicants for select to authenticated using (true);
create policy "applicants insert" on applicants for insert to authenticated with check (not public.is_leader());
create policy "applicants update" on applicants for update to authenticated using (public.my_applicant(ob_person)) with check (public.my_applicant(ob_person));
create policy "applicants delete" on applicants for delete to authenticated using (not public.is_leader());
