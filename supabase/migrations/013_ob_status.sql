-- OBタブ：当日の状況
alter table applicants add column if not exists ob_remind_at timestamptz; -- 朝のリマインドSMSを送った
alter table applicants add column if not exists ob_reply text;            -- 返信あり/返信なし
alter table applicants add column if not exists ob_visit text;            -- 来社/来社なし/辞退/リスケ
-- リアルタイム反映
do $$ begin
  alter publication supabase_realtime add table applicants;
exception when others then null;
end $$;
