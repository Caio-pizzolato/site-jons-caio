alter table public.personal_answers
  alter column answer drop not null,
  add column resolved boolean not null default true;

create or replace function public.grade_public_exercise(exercise uuid, choice integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare question jsonb;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.' using errcode = '42501'; end if;
  select material.payload into question from public.personal_materials material
    where material.id = exercise and material.public_exercise;
  if not found then raise exception 'Este exercício não está mais público.' using errcode = 'P0002'; end if;
  if question->>'questionStyle' = 'open' then
    choice := 0;
  elsif choice is null or choice not between 0 and 3 then
    raise exception 'Escolha uma alternativa válida.' using errcode = '22023';
  end if;
  insert into public.personal_answers (user_id,exercise_id,answer) values (auth.uid(),exercise::text,choice)
    on conflict (user_id,exercise_id) do update set answer=excluded.answer,resolved=true;
  return jsonb_build_object('answer',question->'answer','explanation',question->'explanation');
end;
$$;

CREATE OR REPLACE FUNCTION public.read_learning_summary(target_user uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    where response.resolved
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
$function$;
