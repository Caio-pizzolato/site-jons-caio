begin;

alter table public.personal_materials
  drop constraint public_material_is_book,
  add constraint public_material_is_book check (
    not public_book or (
      payload->>'type' is not distinct from 'livro'
      and jsonb_typeof(payload->'title') is not distinct from 'string'
      and jsonb_typeof(payload->'subject') is not distinct from 'string'
      and jsonb_typeof(payload->'body') is not distinct from 'string'
      and jsonb_typeof(payload->'chapters') is not distinct from 'array'
      and not jsonb_path_exists(payload, '$.chapters[*] ? (!exists(@.title) || !exists(@.body) || @.title.type() != "string" || @.body.type() != "string")')
    )
  );

alter table public.community_messages
  drop constraint community_book_contents,
  add constraint community_book_contents check (
    book is null or (
      jsonb_typeof(book) is not distinct from 'object'
      and octet_length(book::text) < 1600000
      and jsonb_typeof(book->'title') is not distinct from 'string'
      and jsonb_typeof(book->'subject') is not distinct from 'string'
      and jsonb_typeof(book->'introduction') is not distinct from 'string'
      and jsonb_typeof(book->'chapters') is not distinct from 'array'
      and not jsonb_path_exists(book, '$.chapters[*] ? (!exists(@.title) || !exists(@.body) || @.title.type() != "string" || @.body.type() != "string")')
    )
  );

commit;
