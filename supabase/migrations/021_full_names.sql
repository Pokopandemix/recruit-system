-- 担当者名（対応者・OB者・クロ面者）を苗字からフルネームにそろえる
-- スタッフ一覧の名前もフルネームにして苗字は表記ゆれに残す。リーダーの編集範囲にもフルネームを足す
create temp table fn(s text primary key, f text);
insert into fn values
('渕上','渕上玲奈'),('米本','米本ニ一'),('庄司','庄司和夏奈'),('西','西杏佳'),('豊嶋','豊嶋侑加'),
('木村','木村遥香'),('栗原','栗原明'),('根岸','根岸碧空'),('大野','大野安里沙'),('中村','中村響'),
('長島','長島朱翔'),('川畑','川畑優希'),('森田','森田紗矢'),('梶原','梶原篤毅'),('渡部','渡部文音'),
('竹内','竹内瑛'),('堂土','堂土杏音'),('神田','神田樹'),('荒木','荒木紳吾'),('官野','官野琴'),
('野呂','野呂朋代'),('清水','清水奈々子'),('羽澤','羽澤彩佳'),('原尾','原尾紋加'),('大林','大林登生'),
('中田','中田善隆'),('上山','上山凌子'),('安藤','安藤広惺'),('齋藤','齋藤海斗'),('斎藤','齋藤海斗'),
('海斗','齋藤海斗'),('金田','金田美那'),('丸山由','丸山由理'),('丸山','丸山由理'),('戸浦','戸浦彩香');

create or replace function pg_temp.k(v text) returns text language sql immutable as
$$ select regexp_replace(normalize(coalesce(v, ''), NFKC), '\s', '', 'g') $$;

update applicants a set staff = fn.f from fn where pg_temp.k(a.staff) = fn.s;
update applicants a set ob_person = fn.f from fn where pg_temp.k(a.ob_person) = fn.s;
update applicants a set close_person = fn.f from fn where pg_temp.k(a.close_person) = fn.s;

-- スタッフ一覧
do $$
declare
  e jsonb; nm text; full_nm text; al jsonb; out jsonb := '{}'::jsonb; ord jsonb := '[]'::jsonb; x text; res jsonb := '[]'::jsonb;
begin
  for e in select jsonb_array_elements(value->'list') from report_settings where key = 'staff' loop
    nm := e->>'name';
    select f into full_nm from fn where s = pg_temp.k(nm);
    al := coalesce(e->'aliases', '[]'::jsonb);
    if full_nm is not null then al := al || to_jsonb(nm); nm := full_nm; end if;
    if not out ? nm then out := out || jsonb_build_object(nm, '[]'::jsonb); ord := ord || to_jsonb(nm); end if;
    out := jsonb_set(out, array[nm], (out->nm) || al);
  end loop;
  for x in select jsonb_array_elements_text(ord) loop
    res := res || jsonb_build_object('name', x, 'aliases',
      coalesce((select jsonb_agg(distinct v) from jsonb_array_elements_text(out->x) v where pg_temp.k(v) <> pg_temp.k(x)), '[]'::jsonb));
  end loop;
  update report_settings set value = jsonb_set(value, '{list}', res) where key = 'staff';
end $$;

-- アカウントの名前（staff）と編集範囲（staff_names）
update auth.users u set raw_app_meta_data = u.raw_app_meta_data
  || jsonb_build_object('staff', fn.f)
  || jsonb_build_object('staff_names', coalesce(u.raw_app_meta_data->'staff_names', '[]'::jsonb) || to_jsonb(fn.f))
from fn
where pg_temp.k(u.raw_app_meta_data->>'staff') = fn.s;

drop table fn;

-- 確認：苗字だけで残っている人数（0 ならOK）
select count(*) as left_short from applicants a
where pg_temp.k(a.staff) in ('渕上','米本','庄司','西','豊嶋','木村','栗原','根岸','大野','中村','長島','川畑','森田','梶原','渡部','竹内','堂土','神田','荒木','官野','野呂','清水','羽澤','原尾','大林','中田','上山','安藤','齋藤','金田','丸山由','丸山','戸浦')
   or pg_temp.k(a.ob_person) in ('渕上','米本','庄司','西','豊嶋','木村','栗原','根岸','大野','中村','長島','川畑','森田','梶原','渡部','竹内','堂土','神田','荒木','官野','野呂','清水','羽澤','原尾','大林','中田','上山','安藤','齋藤','金田','丸山由','丸山','戸浦');
