alter table expenses add column currency text not null default 'USD';
alter table settlements add column currency text not null default 'USD';

update expenses set currency = household.currency from household where household.id = 1;
update settlements set currency = household.currency from household where household.id = 1;
