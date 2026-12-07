begin;
alter table public.personal_materials
  add column public_book boolean not null default false,
  add constraint public_material_is_book check (
    not public_book or (
      payload->>'type' is not distinct from 'livro'
      and jsonb_typeof(payload->'title') is not distinct from 'string'
      and jsonb_typeof(payload->'subject') is not distinct from 'string'
      and jsonb_typeof(payload->'body') is not distinct from 'string'
      and case when jsonb_typeof(payload->'chapters') = 'array' then
        jsonb_array_length(payload->'chapters') > 0
        and not jsonb_path_exists(payload, '$.chapters[*] ? (!exists(@.title) || !exists(@.body) || @.title.type() != "string" || @.body.type() != "string")')
      else false end
    )
  );

create policy materials_public_books on public.personal_materials
  for select to authenticated using (public_book);
create index personal_materials_public_books on public.personal_materials (user_id, created_at desc, id)
  where public_book;
create unique index personal_materials_book_copy on public.personal_materials (user_id, (payload->>'copiedFrom'))
  where payload->>'copiedFrom' is not null;
commit;
