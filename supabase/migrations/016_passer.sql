-- 採用管理カード（合格者スプシ連動）：フェーズ・ヒット
alter table applicants add column if not exists phase text;
alter table applicants add column if not exists leader_hit text;
alter table applicants add column if not exists manager_hit text;
alter table applicants add column if not exists owner_hit text;
