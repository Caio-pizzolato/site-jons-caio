begin;
create table public.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null unique check (char_length(name) between 1 and 40)
);

create table public.materials (
  id uuid primary key,
  created_at timestamptz not null default now(),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload->>'id' is not null and payload->>'id' = id::text and octet_length(payload::text) < 1600000)
);

create table public.ranking (
  user_id uuid primary key references public.members(user_id) on delete cascade,
  name text not null,
  score integer not null check (score > 0)
);

alter table public.members enable row level security;
alter table public.materials enable row level security;
alter table public.ranking enable row level security;
revoke all on public.members, public.materials, public.ranking from anon, authenticated;
grant select on public.members, public.ranking to authenticated;
grant select, insert, update, delete on public.materials to authenticated;

create policy member_self on public.members for select to authenticated
  using (user_id = (select auth.uid()));
create policy material_members on public.materials for all to authenticated
  using (exists (select 1 from public.members where user_id = (select auth.uid())))
  with check (exists (select 1 from public.members where user_id = (select auth.uid())));
create policy ranking_members on public.ranking for select to authenticated
  using (exists (select 1 from public.members where user_id = (select auth.uid())));

create function public.save_score(new_score integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  player public.members%rowtype;
begin
  select * into player from public.members where user_id = auth.uid();
  if not found then raise exception 'Jogador sem acesso ao espaço.'; end if;
  if new_score is null or new_score <= 0 then raise exception 'Pontuação inválida.'; end if;
  insert into public.ranking as existing (user_id, name, score)
    values (player.user_id, player.name, new_score)
  on conflict (user_id) do update
    set name = excluded.name, score = greatest(existing.score, excluded.score);
end;
$$;
revoke all on function public.save_score(integer) from public, anon, authenticated;
grant execute on function public.save_score(integer) to authenticated;
commit;
