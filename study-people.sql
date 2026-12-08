create view public.study_people with (security_barrier = true) as
  select person.user_id, person.username, person.avatar,
    coalesce(pref.display_name,'') as display_name,
    coalesce(pref.subject,'') as subject,
    concat_ws(' ',person.username,pref.display_name) as search_name,
    goals.completed, goals.total,
    case when goals.total > 0 then goals.completed * 100 / goals.total else 0 end as progress
  from public.flight_profiles person
  left join public.study_profile_preferences pref on pref.user_id = person.user_id
  cross join lateral (
    select count(*) filter (where goal->'done' = 'true'::jsonb)::integer as completed,
      count(*)::integer as total
    from jsonb_array_elements(pref.goals) as row(goal)
    where btrim(goal->>'title') <> ''
  ) goals
  where (select auth.uid()) is not null;

revoke all on public.study_people from public,anon,authenticated;
grant select on public.study_people to authenticated;

create or replace function public.read_study_profile(target_user uuid) returns jsonb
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
    'weekly_goal', coalesce(pref.weekly_goal,0),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object('title',goal->>'title','done',goal->'done') order by position)
      from jsonb_array_elements(pref.goals) with ordinality as row(goal,position)
      where btrim(goal->>'title') <> ''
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

