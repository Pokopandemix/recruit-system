-- 終了の種類：脱落（本人都合）/ 不採用（会社判断）。active=false のときだけ使う。空なら脱落扱い
alter table applicants add column if not exists end_type text;
