begin;

create table public.study_profile_preferences (
  user_id uuid primary key default auth.uid() references public.flight_profiles(user_id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  bio text not null default '' check (char_length(bio) <= 700),
  subject text not null default '' check (char_length(subject) <= 80),
  link text not null default '' check (char_length(link) <= 500 and (link = '' or link like 'https://%')),
  cover text not null default '' check (octet_length(cover) <= 230000 and
    (cover = '' or cover ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$')),
  theme text not null default 'violet' check (theme in ('violet','ocean','forest','sunset','graphite')),
  status text not null default '' check (status in ('','studying','together','projects')),
  show_focus boolean not null default false,
  weekly_goal integer not null default 0 check (weekly_goal between 0 and 6000),
  goals jsonb not null default '[]'::jsonb check (
    case when jsonb_typeof(goals) = 'array' then
      octet_length(goals::text) <= 10000 and jsonb_array_length(goals) <= 8
      and not jsonb_path_exists(goals,
        '$[*] ? (!exists(@.title) || !exists(@.done) || !exists(@.shared) || @.title.type() != "string" || @.done.type() != "boolean" || @.shared.type() != "boolean")')
    else false end
  )
);
alter table public.study_profile_preferences enable row level security;
revoke all on public.study_profile_preferences from public,anon,authenticated;
grant select,insert,update on public.study_profile_preferences to authenticated;
create policy study_profile_preferences_owner on public.study_profile_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.study_focus_sessions (
  user_id uuid not null references public.flight_profiles(user_id) on delete cascade,
  session_id uuid not null,
  completed_at timestamptz not null default now(),
  primary key (user_id,session_id)
);
create index study_focus_sessions_completed on public.study_focus_sessions (user_id,completed_at);
alter table public.study_focus_sessions enable row level security;
revoke all on public.study_focus_sessions from public,anon,authenticated;

create function public.record_study_focus(focus_ids uuid[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or coalesce(cardinality(focus_ids),0) not between 1 and 40 then
    raise exception 'Sessões inválidas.' using errcode = '22023';
  end if;
  insert into public.study_focus_sessions (user_id,session_id)
    select auth.uid(),focus_id from unnest(focus_ids) as focus_id where focus_id is not null
    on conflict do nothing;
end;
$$;

create function public.read_study_profile(target_user uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', person.user_id,
    'username', person.username,
    'avatar', person.avatar,
    'display_name', coalesce(pref.display_name,''),
    'bio', coalesce(pref.bio,''),
    'subject', coalesce(pref.subject,''),
    'link', coalesce(pref.link,''),
    'cover', coalesce(pref.cover,''),
    'theme', coalesce(pref.theme,'violet'),
    'status', coalesce(pref.status,''),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object('title',goal->>'title','done',goal->'done') order by position)
      from jsonb_array_elements(pref.goals) with ordinality as row(goal,position)
      where goal->'shared' = 'true'::jsonb
    ),'[]'::jsonb),
    'focus', case when coalesce(pref.show_focus,false) or person.user_id = auth.uid() then (
      select jsonb_build_object(
        'minutes', count(*) * 25,
        'sessions', count(*),
        'weekly_minutes', count(*) filter (
          where session.completed_at >= (date_trunc('week', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')
        ) * 25,
        'weekly_goal', coalesce(pref.weekly_goal,0),
        'shared', coalesce(pref.show_focus,false)
      )
      from public.study_focus_sessions session where session.user_id = person.user_id
    ) else null end
  )
  from public.flight_profiles person
  left join public.study_profile_preferences pref on pref.user_id = person.user_id
  where auth.uid() is not null and person.user_id = target_user;
$$;

revoke all on function public.read_study_profile(uuid),public.record_study_focus(uuid[]) from public,anon,authenticated;
grant execute on function public.read_study_profile(uuid),public.record_study_focus(uuid[]) to authenticated;

commit;
