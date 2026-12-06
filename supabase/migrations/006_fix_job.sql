-- 旧スプシ取り込みで「職（希望職種）」が job（お仕事）に入っていたのを desired_job に移す
update applicants set desired_job = job, job = null
where desired_job is null and job is not null;

-- 応募管理スプシのプルダウン表記にそろえる
update applicants set desired_job = case
  when desired_job like '動画%' then '動画'
  when desired_job ilike 'sns%' then 'SNS'
  when desired_job ilike 'web%' then 'WEB'
  when desired_job like '人材%' then '人材'
  when desired_job like 'イベント%' then 'イベント'
  when desired_job in ('コールセンター', 'コルセン') then 'コルセン'
  when desired_job like '%事務' then '事務'
  when desired_job like '%秘書%' then '秘書'
  when desired_job like '企画営業%' then '企画営業'
  when desired_job like 'スポーツ%' then 'スポーツ'
  else desired_job end
where desired_job is not null;
update applicants set source = 'Airワーク' where source ilike 'airwork';
update applicants set source = 'Wantedly' where source ilike 'wantedl%';
update applicants set source = 'Indeed' where source = 'indeed';
update applicants set source = 'type' where source = 'Type';
update applicants set days_per_week = '週5' where days_per_week = '5';
