begin;

create table public.call_youtube (
  id boolean primary key default true check (id),
  revision integer not null default 0 check (revision >= 0),
  queue jsonb not null default '[]' check (
    jsonb_typeof(queue) = 'array' and jsonb_array_length(queue) <= 30 and octet_length(queue::text) <= 15000
  ),
  playing boolean not null default false,
  position_seconds double precision not null default 0 check (position_seconds between 0 and 86400),
  anchor_at timestamptz not null default now(),
  playing_item uuid
);
insert into public.call_youtube default values;
alter table public.call_youtube enable row level security;
revoke all on public.call_youtube from public, anon, authenticated;
grant select on public.call_youtube to authenticated;
grant update (queue, playing, position_seconds, playing_item) on public.call_youtube to authenticated;

create policy call_youtube_read on public.call_youtube for select to authenticated
  using (exists (select 1 from public.call_access where user_id = (select auth.uid())));
create policy call_youtube_write on public.call_youtube for update to authenticated
  using (exists (select 1 from public.call_access where user_id = (select auth.uid())))
  with check (exists (select 1 from public.call_access where user_id = (select auth.uid())));

create function public.update_call_youtube() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  if new.playing_item is distinct from old.playing_item
    or new.playing is distinct from old.playing
    or new.position_seconds is distinct from old.position_seconds then
    new.anchor_at := statement_timestamp();
  end if;
  return new;
end;
$$;
revoke all on function public.update_call_youtube() from public, anon, authenticated;
create trigger call_youtube_revision before update on public.call_youtube
  for each row execute function public.update_call_youtube();
alter publication supabase_realtime add table public.call_youtube;
commit;
