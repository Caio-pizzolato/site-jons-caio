begin;
grant update (repo) on public.code_rooms to authenticated;
create policy room_link_owner on public.code_rooms for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
commit;
