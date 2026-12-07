begin;

create table public.study_tools (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('task','flashcard')),
  title text not null check (char_length(btrim(title)) between 1 and 240),
  detail text not null default '' check (char_length(detail) <= 4000),
  subject text not null default '' check (char_length(subject) <= 80),
  due_on date,
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index study_tools_owner on public.study_tools (user_id,created_at);
alter table public.study_tools enable row level security;
revoke all on public.study_tools from anon, authenticated;
grant select, insert, update, delete on public.study_tools to authenticated;
create policy study_tools_owner on public.study_tools for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.code_rooms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.flight_profiles(user_id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  repo text not null default '' check (repo = '' or repo ~ '^[A-Za-z0-9-]+/[A-Za-z0-9_.-]+$'),
  created_at timestamptz not null default now()
);

create table public.code_room_members (
  room_id uuid not null references public.code_rooms(id) on delete cascade,
  user_id uuid not null references public.flight_profiles(user_id) on delete cascade,
  primary key (room_id,user_id)
);

create table public.code_files (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.code_rooms(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  content text not null default '' check (octet_length(content) <= 100000),
  revision integer not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now(),
  unique (room_id,name)
);

alter table public.code_rooms enable row level security;
alter table public.code_room_members enable row level security;
alter table public.code_files enable row level security;
revoke all on public.code_rooms, public.code_room_members, public.code_files from anon, authenticated;
grant select, insert on public.code_rooms to authenticated;
grant select on public.code_room_members to authenticated;
grant select, insert on public.code_files to authenticated;
grant update (content) on public.code_files to authenticated;

create function public.can_open_code_room(room uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.code_rooms where id = room and owner_id = auth.uid())
      or exists (select 1 from public.code_room_members where room_id = room and user_id = auth.uid());
$$;
revoke all on function public.can_open_code_room(uuid) from public, anon, authenticated;
grant execute on function public.can_open_code_room(uuid) to authenticated;

create policy room_read on public.code_rooms for select to authenticated using (owner_id = (select auth.uid()) or public.can_open_code_room(id));
create policy room_create on public.code_rooms for insert to authenticated with check (owner_id = (select auth.uid()));
create policy team_read on public.code_room_members for select to authenticated using (public.can_open_code_room(room_id));
create policy code_read on public.code_files for select to authenticated using (public.can_open_code_room(room_id));
create policy code_create on public.code_files for insert to authenticated with check (public.can_open_code_room(room_id));
create policy code_edit on public.code_files for update to authenticated
  using (public.can_open_code_room(room_id)) with check (public.can_open_code_room(room_id));

create function public.bump_code_revision() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$$;
create trigger code_file_revision before update on public.code_files
for each row execute function public.bump_code_revision();

create function public.invite_to_code_room(room uuid, invited_username text) returns void
language plpgsql security definer set search_path = ''
as $$
declare invited uuid;
begin
  if not exists (select 1 from public.code_rooms where id = room and owner_id = auth.uid()) then
    raise exception 'Somente o dono pode editar os convites.';
  end if;
  select user_id into invited from public.flight_profiles where username = lower(btrim(invited_username));
  if invited is null then raise exception 'Usuário não encontrado.'; end if;
  if invited = auth.uid() then return; end if;
  insert into public.code_room_members (room_id,user_id) values (room,invited) on conflict do nothing;
end;
$$;
revoke all on function public.invite_to_code_room(uuid,text) from public, anon, authenticated;
grant execute on function public.invite_to_code_room(uuid,text) to authenticated;
commit;
