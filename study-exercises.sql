begin;

create table public.exercise_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  unique (id,user_id)
);
create unique index exercise_folders_user_name on public.exercise_folders (user_id,lower(btrim(name)));
alter table public.exercise_folders enable row level security;
revoke all on public.exercise_folders from public,anon,authenticated;
grant select,insert,delete on public.exercise_folders to authenticated;
create policy exercise_folders_owner on public.exercise_folders for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

alter table public.personal_materials
  add column public_exercise boolean not null default false,
  add column exercise_folder_id uuid,
  add constraint exercise_folder_owner foreign key (exercise_folder_id,user_id)
    references public.exercise_folders(id,user_id) on delete set null (exercise_folder_id),
  add constraint only_exercises_in_folders check (
    exercise_folder_id is null or (payload->>'type') is not distinct from 'exercicio'
  ),
  add constraint public_exercise_has_question check (
    not public_exercise or (
      (payload->>'type') is not distinct from 'exercicio'
      and jsonb_typeof(payload->'title') is not distinct from 'string'
      and jsonb_typeof(payload->'subject') is not distinct from 'string'
      and jsonb_typeof(payload->'scope') is not distinct from 'string'
      and jsonb_typeof(payload->'body') is not distinct from 'string'
      and jsonb_typeof(payload->'explanation') is not distinct from 'string'
      and jsonb_typeof(payload->'answer') is not distinct from 'number'
      and coalesce(payload->>'answer','') in ('0','1','2','3')
      and case when jsonb_typeof(payload->'options') = 'array' then
        jsonb_array_length(payload->'options') = 4 and
        not jsonb_path_exists(payload,'$.options[*] ? (@.type() != "string")')
      else false end
    )
  );
create index personal_materials_exercise_folder on public.personal_materials(exercise_folder_id,user_id)
  where exercise_folder_id is not null;
create index personal_materials_public_exercise on public.personal_materials(created_at desc,id)
  where public_exercise;

create function public.list_public_exercises() returns table(payload jsonb, author text)
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id',material.id,'type','exercicio','title',material.payload->>'title',
    'subject',material.payload->>'subject','scope',material.payload->>'scope',
    'body',material.payload->>'body','options',material.payload->'options'
  ), person.username
  from public.personal_materials material
  join public.flight_profiles person on person.user_id = material.user_id
  where auth.uid() is not null and material.public_exercise
  order by material.created_at desc,material.id;
$$;

create function public.grade_public_exercise(exercise uuid, choice integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare question jsonb;
begin
  if auth.uid() is null or choice is null or choice not between 0 and 3 then
    raise exception 'Escolha uma alternativa válida.' using errcode = '22023';
  end if;
  select material.payload into question from public.personal_materials material
    where material.id = exercise and material.public_exercise;
  if not found then raise exception 'Este exercício não está mais público.' using errcode = 'P0002'; end if;
  insert into public.personal_answers (user_id,exercise_id,answer) values (auth.uid(),exercise::text,choice)
    on conflict (user_id,exercise_id) do update set answer=excluded.answer;
  return jsonb_build_object('answer',question->'answer','explanation',question->'explanation');
end;
$$;

revoke all on function public.list_public_exercises(), public.grade_public_exercise(uuid,integer) from public,anon,authenticated;
grant execute on function public.list_public_exercises(), public.grade_public_exercise(uuid,integer) to authenticated;

alter table public.study_profile_preferences
  add column show_learning_summary boolean not null default false;

create function public.read_learning_summary(target_user uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with allowed as (
    select person.user_id,
      coalesce(pref.show_learning_summary,false) as shared
    from public.flight_profiles person
    left join public.study_profile_preferences pref on pref.user_id = person.user_id
    where auth.uid() is not null and person.user_id = target_user
      and (person.user_id = auth.uid() or pref.show_learning_summary)
  ), answered as (
    select response.exercise_id, case
      when response.exercise_id ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
      then response.exercise_id::uuid end as material_id
    from public.personal_answers response join allowed person on person.user_id = response.user_id
  ), activity as (
    select 'book' as kind, coalesce(nullif(btrim(book.payload->>'subject'),''),'Sem tema') as subject
    from public.personal_materials book join allowed person on person.user_id = book.user_id
    where book.payload->>'type' = 'livro'
    union all
    select 'exercise', coalesce(nullif(btrim(question.payload->>'subject'),''),
      case when answered.exercise_id = 'sample-revision-quiz' then 'Métodos de estudo' else 'Sem tema' end)
    from answered
    left join public.personal_materials question on question.id = answered.material_id
      and question.payload->>'type' = 'exercicio'
      and (question.user_id = target_user or question.public_exercise)
  ), themes as (
    select min(subject) as subject,count(*) as total
    from activity group by lower(subject)
    order by total desc,subject limit 5
  )
  select jsonb_build_object(
    'shared',allowed.shared,
    'books',(select count(*) from activity where kind = 'book'),
    'exercises',(select count(*) from activity where kind = 'exercise'),
    'themes',coalesce((select jsonb_agg(jsonb_build_object('name',subject,'count',total) order by total desc,subject) from themes),'[]'::jsonb)
  )
  from allowed;
$$;

revoke all on function public.read_learning_summary(uuid) from public,anon,authenticated;
grant execute on function public.read_learning_summary(uuid) to authenticated;

commit;
