-- 旧スプシ取り込みで「職（希望職種）」が job（お仕事）に入っていたのを desired_job に移す
update applicants set desired_job = job, job = null
where desired_job is null and job is not null;

-- 表記ゆれをそろえる
update applicants set desired_job = '動画編集' where desired_job = '動画';
update applicants set desired_job = 'webデザイン' where desired_job = 'Webデザイン';
update applicants set desired_job = 'コールセンター' where desired_job = 'コルセン';
update applicants set desired_job = '社長秘書' where desired_job like '社長秘書%';
update applicants set desired_job = '一般事務' where desired_job = '事務';
update applicants set source = 'Indeed' where source = 'indeed';
update applicants set source = 'type' where source = 'Type';
update applicants set source = 'Wantedly' where source = 'Wantedlly';
update applicants set days_per_week = '週5' where days_per_week = '5';
