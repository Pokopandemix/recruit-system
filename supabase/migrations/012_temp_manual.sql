-- 温度感を手で選んだとき（熱い/普通/微妙）
alter table applicants add column if not exists temp_manual text;
