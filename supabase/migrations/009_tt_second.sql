-- TimeTreeに登録した二次面接の予定（uuid|日時）
alter table applicants add column if not exists tt_second text;
