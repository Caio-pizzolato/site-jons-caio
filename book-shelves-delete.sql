grant delete on public.book_shelves to authenticated;
create policy shelves_delete_own on public.book_shelves
  for delete to authenticated using (user_id = (select auth.uid()));
