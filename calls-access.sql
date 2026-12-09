create table public.call_access (
  user_id uuid primary key references public.flight_profiles(user_id) on delete cascade,
  role text not null default 'guest' check (role in ('owner','guest'))
);
create unique index call_access_single_owner on public.call_access(role) where role = 'owner';
alter table public.call_access enable row level security;
revoke all on public.call_access from public,anon,authenticated;
grant select,delete on public.call_access to authenticated;
grant insert (user_id) on public.call_access to authenticated;

create function public.can_manage_calls() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.call_access where user_id = auth.uid() and role = 'owner');
$$;
revoke all on function public.can_manage_calls() from public,anon,authenticated;
grant execute on function public.can_manage_calls() to authenticated;

create policy call_access_read on public.call_access for select to authenticated
  using (user_id = (select auth.uid()) or (select public.can_manage_calls()));
create policy call_access_invite on public.call_access for insert to authenticated
  with check (role = 'guest' and (select public.can_manage_calls()));
create policy call_access_revoke on public.call_access for delete to authenticated
  using (role = 'guest' and (select public.can_manage_calls()));

insert into public.call_access (user_id,role)
select profiles.user_id,'owner'
from public.flight_profiles profiles join auth.users account on account.id = profiles.user_id
where profiles.username = 'caio_pizzolato' and account.email = 'caio_pizzolato@estudio-pessoal.example.com';
