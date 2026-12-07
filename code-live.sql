begin;

grant delete on public.code_rooms to authenticated;
create policy room_delete_owner on public.code_rooms for delete to authenticated
  using (owner_id = (select auth.uid()));

create table public.code_live_seed (
  file_id uuid primary key references public.code_files(id) on delete cascade,
  payload text not null check (octet_length(payload) between 1 and 180000)
);
create table public.code_live_updates (
  file_id uuid not null references public.code_files(id) on delete cascade,
  seq integer not null,
  operation_id uuid not null,
  payload text not null check (octet_length(payload) between 1 and 180000),
  primary key (file_id,seq),
  unique (file_id,operation_id)
);
alter table public.code_live_seed enable row level security;
alter table public.code_live_updates enable row level security;
revoke all on public.code_live_seed, public.code_live_updates from anon, authenticated;
grant select on public.code_live_updates to authenticated;

create function public.can_open_code_file(file uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.code_files where id=file and public.can_open_code_room(room_id));
$$;
revoke all on function public.can_open_code_file(uuid) from public, anon, authenticated;
grant execute on function public.can_open_code_file(uuid) to authenticated;

create policy code_live_read on public.code_live_updates for select to authenticated
  using (public.can_open_code_file(file_id));

create function public.open_live_file(file uuid, initial text) returns text
language plpgsql security definer set search_path = ''
as $$
declare state text;
begin
  if not public.can_open_code_file(file) then raise exception 'Arquivo indisponível.'; end if;
  insert into public.code_live_seed(file_id,payload) values(file,initial) on conflict do nothing;
  select payload into strict state from public.code_live_seed where file_id=file;
  return state;
end;
$$;
revoke all on function public.open_live_file(uuid,text) from public, anon, authenticated;
grant execute on function public.open_live_file(uuid,text) to authenticated;

create function public.append_live_edit(file uuid, operation uuid, edit text) returns integer
language plpgsql security definer set search_path = ''
as $$
declare next_seq integer;
begin
  if not public.can_open_code_file(file) then raise exception 'Arquivo indisponível.'; end if;
  perform 1 from public.code_files where id=file for update;
  select seq into next_seq from public.code_live_updates where file_id=file and operation_id=operation;
  if found then return next_seq; end if;
  select coalesce(max(seq),0)+1 into next_seq from public.code_live_updates where file_id=file;
  insert into public.code_live_updates(file_id,seq,operation_id,payload) values(file,next_seq,operation,edit);
  return next_seq;
end;
$$;
revoke all on function public.append_live_edit(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.append_live_edit(uuid,uuid,text) to authenticated;

create function public.can_join_live_topic(topic text) returns boolean
language sql stable set search_path = ''
as $$
  select case when topic ~ '^code-file:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then public.can_open_code_file(substr(topic,11)::uuid) else false end;
$$;
revoke all on function public.can_join_live_topic(text) from public, anon, authenticated;
grant execute on function public.can_join_live_topic(text) to authenticated;

create policy code_live_broadcast_read on realtime.messages for select to authenticated
  using (extension='broadcast' and public.can_join_live_topic((select realtime.topic())));
create policy code_live_broadcast_send on realtime.messages for insert to authenticated
  with check (extension='broadcast' and public.can_join_live_topic((select realtime.topic())));
commit;
