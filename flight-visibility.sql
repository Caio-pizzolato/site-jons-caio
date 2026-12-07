begin;
alter table public.flight_profiles
  add column appears_in_flight boolean not null default true;

update public.flight_profiles
set appears_in_flight = false
where username in ('teste_a_24d1db5d21da', 'teste_b_24d1db5d21da', 'teste_a_db708385', 'teste_b_db708385');
commit;
