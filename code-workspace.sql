begin;

create table public.code_folders (
  room_id uuid not null references public.code_rooms(id) on delete cascade,
  name text not null,
  primary key (room_id,name)
);
alter table public.code_folders enable row level security;
revoke all on public.code_folders from anon, authenticated;
grant select, insert on public.code_folders to authenticated;

create policy code_folder_read on public.code_folders
  for select to authenticated using (public.can_open_code_room(room_id));
create policy code_folder_create on public.code_folders
  for insert to authenticated with check (public.can_open_code_room(room_id));

create function public.validate_code_path() returns trigger
language plpgsql set search_path = '' as $$
declare
  folder boolean := TG_TABLE_NAME = 'code_folders';
begin
  if not public.can_open_code_room(new.room_id) then
    raise exception 'Sem acesso a este projeto.' using errcode = '42501';
  end if;
  if char_length(new.name) not between 1 and 120
    or new.name ~ '(^|/)([[:space:]]*|\.|\.\.)(/|$)'
    or new.name ~ '[[:cntrl:]]'
    or strpos(new.name,chr(92)) > 0 then
    raise exception 'Caminho inválido.' using errcode = '23514';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.room_id::text,0));
  if exists (
    select 1 from public.code_files file where file.room_id = new.room_id
      and (file.name = new.name or starts_with(new.name,file.name || '/')
        or (not folder and starts_with(file.name,new.name || '/')))
  ) or (not folder and exists (
    select 1 from public.code_folders item where item.room_id = new.room_id
      and (item.name = new.name or starts_with(item.name,new.name || '/'))
  )) then
    raise exception 'Já existe um arquivo ou pasta nesse caminho.' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke all on function public.validate_code_path() from public, anon, authenticated;

create trigger validate_folder_path before insert on public.code_folders
  for each row execute function public.validate_code_path();
create trigger validate_file_path before insert on public.code_files
  for each row execute function public.validate_code_path();

grant select on public.code_live_seed to authenticated;
create policy code_seed_read on public.code_live_seed for select to authenticated using (
  exists (select 1 from public.code_files file where file.id = file_id)
);

commit;
