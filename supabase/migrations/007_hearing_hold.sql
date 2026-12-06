-- 保留・二次面接ヒアリング・合格連絡ヒアリングの列
alter table applicants add column if not exists hold_since timestamptz;
alter table applicants add column if not exists h2_days text;
alter table applicants add column if not exists h2_start text;
alter table applicants add column if not exists h2_location text;
alter table applicants add column if not exists h2_result text;
alter table applicants add column if not exists h2_direct text;
alter table applicants add column if not exists h2_parent text;
alter table applicants add column if not exists h2_money text;
alter table applicants add column if not exists h2_health text;
alter table applicants add column if not exists h2_rent text;
alter table applicants add column if not exists h2_note text;
alter table applicants add column if not exists start_date text;
alter table applicants add column if not exists thanks text;
alter table applicants add column if not exists pass_note text;

-- 住まい：「東京」→「東京都」のように都道府県名にそろえる
update applicants a set residence = p.pref
from (values ('北海道','北海道'),('青森','青森県'),('岩手','岩手県'),('宮城','宮城県'),('秋田','秋田県'),('山形','山形県'),('福島','福島県'),('茨城','茨城県'),('栃木','栃木県'),('群馬','群馬県'),('埼玉','埼玉県'),('千葉','千葉県'),('東京','東京都'),('神奈川','神奈川県'),('新潟','新潟県'),('富山','富山県'),('石川','石川県'),('福井','福井県'),('山梨','山梨県'),('長野','長野県'),('岐阜','岐阜県'),('静岡','静岡県'),('愛知','愛知県'),('三重','三重県'),('滋賀','滋賀県'),('京都','京都府'),('大阪','大阪府'),('兵庫','兵庫県'),('奈良','奈良県'),('和歌山','和歌山県'),('鳥取','鳥取県'),('島根','島根県'),('岡山','岡山県'),('広島','広島県'),('山口','山口県'),('徳島','徳島県'),('香川','香川県'),('愛媛','愛媛県'),('高知','高知県'),('福岡','福岡県'),('佐賀','佐賀県'),('長崎','長崎県'),('熊本','熊本県'),('大分','大分県'),('宮崎','宮崎県'),('鹿児島','鹿児島県'),('沖縄','沖縄県')) as p(short, pref)
where a.residence = p.short;
