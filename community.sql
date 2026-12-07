begin;
create table public.community_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.flight_profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  body text not null default '' check (char_length(body) <= 2000),
  image text check (
    octet_length(image) <= 699090
    and image ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$'
  ),
  check (btrim(body) <> '' or image is not null)
);

create table public.community_reactions (
  message_id bigint not null references public.community_messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.flight_profiles(user_id) on delete cascade,
  emoji text not null check (emoji in ('heart','laugh','clap')),
  primary key (message_id,user_id,emoji)
);

alter table public.community_messages enable row level security;
alter table public.community_reactions enable row level security;
revoke all on public.community_messages, public.community_reactions from anon, authenticated;
grant select, insert, delete on public.community_messages, public.community_reactions to authenticated;
grant usage on sequence public.community_messages_id_seq to authenticated;

create policy messages_read on public.community_messages for select to authenticated
  using (exists (select 1 from public.flight_profiles where user_id = (select auth.uid())));
create policy messages_post on public.community_messages for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy messages_delete on public.community_messages for delete to authenticated
  using (user_id = (select auth.uid()));

create policy reactions_read on public.community_reactions for select to authenticated
  using (exists (select 1 from public.flight_profiles where user_id = (select auth.uid())));
create policy reactions_post on public.community_reactions for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy reactions_delete on public.community_reactions for delete to authenticated
  using (user_id = (select auth.uid()));
commit;
