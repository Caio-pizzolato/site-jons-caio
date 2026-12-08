create table public.book_shelves (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 unique (id,user_id)
);
create unique index book_shelves_user_name on public.book_shelves(user_id,lower(btrim(name)));
alter table public.book_shelves enable row level security;
revoke all on public.book_shelves from anon, authenticated;
grant select,insert on public.book_shelves to authenticated;
create policy shelves_read_own on public.book_shelves for select to authenticated using (user_id=(select auth.uid()));
create policy shelves_create_own on public.book_shelves for insert to authenticated with check (user_id=(select auth.uid()));
alter table public.personal_materials add column shelf_id uuid,
 add constraint book_shelf_owner foreign key(shelf_id,user_id) references public.book_shelves(id,user_id) on delete set null (shelf_id),
 add constraint books_only_on_shelves check (shelf_id is null or (payload->>'type') is not distinct from 'livro');
create index personal_materials_shelf_id on public.personal_materials(shelf_id,user_id) where shelf_id is not null;
