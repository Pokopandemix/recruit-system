-- 入社後の人員：役職・業務委託契約の締結
alter table applicants add column if not exists position text;
alter table applicants add column if not exists contract_signed boolean not null default false;
