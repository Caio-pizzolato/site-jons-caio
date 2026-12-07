begin;
alter table public.community_messages
  add column book jsonb,
  add constraint community_book_contents check (
    book is null or (
      jsonb_typeof(book) = 'object'
      and octet_length(book::text) < 1600000
      and jsonb_typeof(book->'title') is not distinct from 'string'
      and jsonb_typeof(book->'subject') is not distinct from 'string'
      and jsonb_typeof(book->'introduction') is not distinct from 'string'
      and case when jsonb_typeof(book->'chapters') = 'array' then
        jsonb_array_length(book->'chapters') > 0
        and not jsonb_path_exists(book, '$.chapters[*] ? (!exists(@.title) || !exists(@.body) || @.title.type() != "string" || @.body.type() != "string")')
      else false end
    )
  );
commit;
