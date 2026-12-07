begin;

create function public.rename_code_entry(
  target_room uuid, source_path text, new_name text, target_file uuid default null
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  destination text;
  is_folder boolean := target_file is null;
  parent_length integer;
begin
  if not public.can_open_code_room(target_room) then
    raise exception 'Sem acesso a este projeto.' using errcode = '42501';
  end if;
  if source_path is null or source_path = '' or new_name is null
    or new_name <> btrim(new_name) or new_name in ('','.','..')
    or new_name ~ '[[:cntrl:]/]' or strpos(new_name,chr(92)) > 0 then
    raise exception 'Informe um nome válido, sem barras.' using errcode = '23514';
  end if;

  parent_length := char_length(source_path) - char_length(split_part(source_path,'/',-1));
  destination := left(source_path,parent_length) || new_name;
  if char_length(destination) > 120 then
    raise exception 'O caminho pode ter no máximo 120 caracteres.' using errcode = '23514';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_room::text,0));
  if is_folder then
    if not exists (
      select 1 from public.code_folders f where f.room_id = target_room
        and (f.name = source_path or starts_with(f.name,source_path || '/'))
    ) and not exists (
      select 1 from public.code_files f where f.room_id = target_room
        and starts_with(f.name,source_path || '/')
    ) then
      raise exception 'A pasta já mudou de nome ou não está disponível.' using errcode = 'P0002';
    end if;
  elsif not exists (
    select 1 from public.code_files f where f.id = target_file
      and f.room_id = target_room and f.name = source_path
  ) then
    raise exception 'O arquivo já mudou de nome ou não está disponível.' using errcode = 'P0002';
  end if;

  if destination = source_path then return destination; end if;
  if exists (
    select 1 from public.code_files f where f.room_id = target_room
      and (f.name = destination or starts_with(f.name,destination || '/'))
  ) or exists (
    select 1 from public.code_folders f where f.room_id = target_room
      and (f.name = destination or starts_with(f.name,destination || '/'))
  ) then
    raise exception 'Já existe um arquivo ou pasta com esse nome.' using errcode = '23505';
  end if;

  if is_folder then
    if exists (
      select 1 from public.code_files f where f.room_id = target_room
        and starts_with(f.name,source_path || '/')
        and char_length(f.name) + char_length(destination) - char_length(source_path) > 120
    ) or exists (
      select 1 from public.code_folders f where f.room_id = target_room
        and starts_with(f.name,source_path || '/')
        and char_length(f.name) + char_length(destination) - char_length(source_path) > 120
    ) then
      raise exception 'O novo nome deixaria um caminho interno com mais de 120 caracteres.' using errcode = '23514';
    end if;
    update public.code_folders f
      set name = destination || substr(f.name,char_length(source_path)+1)
      where f.room_id = target_room and (f.name = source_path or starts_with(f.name,source_path || '/'));
    update public.code_files f
      set name = destination || substr(f.name,char_length(source_path)+1)
      where f.room_id = target_room and starts_with(f.name,source_path || '/');
  else
    update public.code_files f set name = destination
      where f.id = target_file and f.room_id = target_room and f.name = source_path;
  end if;
  return destination;
end;
$$;

revoke all on function public.rename_code_entry(uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.rename_code_entry(uuid,text,text,uuid) to authenticated;

commit;
