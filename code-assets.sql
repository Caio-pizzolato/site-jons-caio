begin;

insert into storage.buckets (id,name,public,file_size_limit)
values ('code-attachments','code-attachments',false,25000000);

alter table public.code_files
  add column asset_size integer,
  add column asset_type text,
  add column asset_uploaded_by uuid,
  add column asset_ready boolean not null default true,
  add column asset_key text generated always as (
    case when asset_size is not null then room_id::text || '/' || id::text end
  ) stored,
  add constraint code_file_asset_shape check (
    (asset_size is null and asset_type is null and asset_uploaded_by is null and asset_ready)
    or (asset_size is not null and asset_size between 0 and 25000000 and asset_type is not null
      and char_length(asset_type) between 1 and 120 and asset_uploaded_by is not null and content = '')
  );
create unique index code_files_asset_key on public.code_files (asset_key) where asset_key is not null;

create table public.code_asset_cleanup (
  asset_key text primary key,
  room_id uuid not null,
  requested_by uuid,
  created_at timestamptz not null default now()
);
alter table public.code_asset_cleanup enable row level security;
revoke all on public.code_asset_cleanup from public, anon, authenticated;
grant select on public.code_asset_cleanup to authenticated;
create policy code_asset_cleanup_read on public.code_asset_cleanup for select to authenticated
  using (requested_by = (select auth.uid()) or public.can_open_code_room(room_id));

create policy code_asset_insert_guard on public.code_files as restrictive for insert to authenticated
  with check (
    asset_size is null or (
      not asset_ready and asset_uploaded_by = (select auth.uid())
      and not exists (select 1 from public.code_asset_cleanup pending
        where pending.asset_key = code_files.room_id::text || '/' || code_files.id::text)
    )
  );

create policy code_asset_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'code-attachments' and exists (
    select 1 from public.code_files file where file.asset_key = objects.name and not file.asset_ready
      and file.asset_uploaded_by = (select auth.uid())
  )
);
create policy code_asset_read on storage.objects for select to authenticated using (
  bucket_id = 'code-attachments' and (
    exists (select 1 from public.code_files file where file.asset_key = objects.name and file.asset_ready)
    or (storage.allow_any_operation(array['object.delete','object.delete_many']) and
      exists (select 1 from public.code_asset_cleanup pending where pending.asset_key = objects.name))
  )
);
create policy code_asset_remove on storage.objects for delete to authenticated using (
  bucket_id = 'code-attachments' and exists (
    select 1 from public.code_asset_cleanup pending where pending.asset_key = objects.name
  )
);

create or replace function public.can_open_code_file(file uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.code_files
    where id = file and asset_key is null and public.can_open_code_room(room_id));
$$;
drop policy code_seed_read on public.code_live_seed;
create policy code_seed_read on public.code_live_seed for select to authenticated
  using (public.can_open_code_file(file_id));

create function public.finish_code_asset_upload(target_room uuid,target_file uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can_open_code_room(target_room) then
    raise exception 'Sem acesso a este projeto.' using errcode = '42501';
  end if;
  update public.code_files file set asset_ready = true
    where file.room_id = target_room and file.id = target_file and file.asset_uploaded_by = auth.uid()
      and exists (select 1 from storage.objects asset where asset.bucket_id = 'code-attachments'
        and asset.name = file.asset_key and asset.metadata->>'size' = file.asset_size::text);
  if not found then raise exception 'O anexo ainda não está disponível.' using errcode = 'P0002'; end if;
end;
$$;

create function public.queue_code_asset_removal() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.code_asset_cleanup (asset_key,room_id,requested_by)
    values (old.asset_key,old.room_id,auth.uid()) on conflict do nothing;
  return old;
end;
$$;
create trigger queue_code_asset_removal after delete on public.code_files
  for each row when (old.asset_key is not null) execute function public.queue_code_asset_removal();

create function public.cancel_code_asset_upload(target_room uuid,target_file uuid) returns void
language sql security definer set search_path = ''
as $$
  delete from public.code_files file where file.room_id = target_room and file.id = target_file
    and file.asset_uploaded_by = auth.uid() and not file.asset_ready and public.can_open_code_room(target_room);
$$;

create function public.reap_code_asset_uploads() returns void
language sql security definer set search_path = ''
as $$
  delete from public.code_files file where file.asset_uploaded_by = auth.uid() and not file.asset_ready
    and file.updated_at < now() - interval '2 hours' and public.can_open_code_room(file.room_id);
$$;

create function public.finish_code_asset_cleanup(paths text[]) returns void
language sql security definer set search_path = ''
as $$
  delete from public.code_asset_cleanup pending
    where pending.asset_key = any(paths)
      and (pending.requested_by = auth.uid() or public.can_open_code_room(pending.room_id))
      and not exists (select 1 from storage.objects asset where asset.bucket_id = 'code-attachments'
        and asset.name = pending.asset_key);
$$;

create function public.delete_code_entry(target_room uuid,source_path text,target_file uuid default null)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  files_deleted integer;
  folders_deleted integer;
begin
  if not public.can_open_code_room(target_room) then
    raise exception 'Sem acesso a este projeto.' using errcode = '42501';
  end if;
  if source_path is null or source_path = '' then
    raise exception 'Informe um arquivo ou pasta.' using errcode = '23514';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_room::text,0));
  if target_file is not null then
    delete from public.code_files f where f.room_id = target_room and f.id = target_file and f.name = source_path;
    get diagnostics files_deleted = row_count;
    if files_deleted = 0 then
      raise exception 'O arquivo mudou ou já foi excluído.' using errcode = 'P0002';
    end if;
    return files_deleted;
  end if;
  delete from public.code_files f where f.room_id = target_room and starts_with(f.name,source_path || '/');
  get diagnostics files_deleted = row_count;
  delete from public.code_folders f where f.room_id = target_room
    and (f.name = source_path or starts_with(f.name,source_path || '/'));
  get diagnostics folders_deleted = row_count;
  if files_deleted + folders_deleted = 0 then
    raise exception 'A pasta mudou ou já foi excluída.' using errcode = 'P0002';
  end if;
  return files_deleted;
end;
$$;

revoke all on function public.finish_code_asset_upload(uuid,uuid),
  public.queue_code_asset_removal(),public.finish_code_asset_cleanup(text[]),
  public.cancel_code_asset_upload(uuid,uuid),public.reap_code_asset_uploads(),
  public.delete_code_entry(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.finish_code_asset_upload(uuid,uuid),
  public.cancel_code_asset_upload(uuid,uuid),public.reap_code_asset_uploads(),
  public.finish_code_asset_cleanup(text[]),public.delete_code_entry(uuid,text,uuid) to authenticated;

commit;
