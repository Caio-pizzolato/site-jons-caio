create function public.move_code_file(
  target_room uuid, target_file uuid, source_path text, destination_folder text
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  destination text;
begin
  if not public.can_open_code_room(target_room) then
    raise exception 'Sem acesso a este projeto.' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_room::text,0));
  if not exists (
    select 1 from public.code_files
    where id = target_file and room_id = target_room and name = source_path and asset_ready
  ) then
    raise exception 'O arquivo mudou de lugar ou não está disponível.' using errcode = 'P0002';
  end if;
  if destination_folder is null or (destination_folder <> '' and not (
    exists (select 1 from public.code_folders where room_id = target_room
      and (name = destination_folder or starts_with(name,destination_folder || '/')))
    or exists (select 1 from public.code_files where room_id = target_room
      and starts_with(name,destination_folder || '/'))
  )) or exists (select 1 from public.code_files where room_id = target_room and name = destination_folder) then
    raise exception 'A pasta de destino não está disponível.' using errcode = 'P0002';
  end if;
  destination := case when destination_folder = '' then '' else destination_folder || '/' end
    || split_part(source_path,'/',-1);
  if char_length(destination) > 120 then
    raise exception 'O caminho pode ter no máximo 120 caracteres.' using errcode = '23514';
  end if;
  if source_path = destination then return destination; end if;
  if exists (select 1 from public.code_files where room_id = target_room
    and (name = destination or starts_with(name,destination || '/')))
    or exists (select 1 from public.code_folders where room_id = target_room
    and (name = destination or starts_with(name,destination || '/'))) then
    raise exception 'Já existe um arquivo ou pasta com esse nome no destino.' using errcode = '23505';
  end if;
  update public.code_files set name = destination
    where id = target_file and room_id = target_room and name = source_path;
  if not found then
    raise exception 'O arquivo mudou de lugar ou não está disponível.' using errcode = 'P0002';
  end if;
  return destination;
end;
$$;

revoke all on function public.move_code_file(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.move_code_file(uuid,uuid,text,text) to authenticated;
