begin;

create table public.flight_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,24}$'),
  avatar text not null check (
    octet_length(avatar) <= 341370
    and avatar ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$'
  ),
  sound text check (
    octet_length(sound) <= 1398150
    and sound ~ '^data:audio/(mpeg|mp3);base64,[A-Za-z0-9+/]+={0,2}$'
  )
);

create table public.personal_materials (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object' and payload->>'id' is not null
    and payload->>'id' = id::text and octet_length(payload::text) < 1600000
  )
);

create index personal_materials_owner on public.personal_materials (user_id, created_at desc, id);

create table public.personal_answers (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id text not null check (char_length(exercise_id) between 1 and 100),
  answer integer not null check (answer between 0 and 3),
  primary key (user_id, exercise_id)
);

create table public.personal_ranking (
  user_id uuid primary key references public.flight_profiles(user_id) on delete cascade,
  name text not null,
  score integer not null check (score > 0)
);

alter table public.flight_profiles enable row level security;
alter table public.personal_materials enable row level security;
alter table public.personal_answers enable row level security;
alter table public.personal_ranking enable row level security;

revoke all on public.flight_profiles, public.personal_materials, public.personal_answers, public.personal_ranking from anon, authenticated;
grant select, insert, update on public.flight_profiles to authenticated;
grant select, insert, update, delete on public.personal_materials to authenticated;
grant select, insert, update on public.personal_answers to authenticated;
grant select on public.personal_ranking to authenticated;

create policy profiles_signed_in on public.flight_profiles for select to authenticated
  using (true);
create policy profiles_insert_self on public.flight_profiles for insert to authenticated
  with check (user_id = (select auth.uid()) and username || '@estudio-pessoal.example.com' = (select auth.jwt()->>'email'));
create policy profiles_update_self on public.flight_profiles for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and username || '@estudio-pessoal.example.com' = (select auth.jwt()->>'email'));

create policy materials_owner on public.personal_materials for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy answers_owner on public.personal_answers for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy ranking_signed_in on public.personal_ranking for select to authenticated
  using (true);

create function public.save_personal_score(new_score integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  player public.flight_profiles%rowtype;
begin
  select * into player from public.flight_profiles where user_id = auth.uid();
  if not found then raise exception 'Complete seu perfil primeiro.'; end if;
  if new_score is null or new_score <= 0 then raise exception 'Pontuação inválida.'; end if;
  insert into public.personal_ranking as existing (user_id, name, score)
    values (player.user_id, player.username, new_score)
  on conflict (user_id) do update
    set score = greatest(existing.score, excluded.score);
end;
$$;
revoke all on function public.save_personal_score(integer) from public, anon, authenticated;
grant execute on function public.save_personal_score(integer) to authenticated;

-- Preserve legacy shared rows for manual assignment by the project owner.
do $$
begin
  if to_regclass('public.materials') is not null then
    revoke all on public.materials from anon, authenticated;
  end if;
end;
$$;
commit;
