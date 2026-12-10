begin;

alter table public.personal_materials
  drop constraint public_exercise_has_question,
  add constraint public_exercise_has_question check (
    not public_exercise or (
      (payload->>'type') is not distinct from 'exercicio'
      and jsonb_typeof(payload->'title') is not distinct from 'string'
      and jsonb_typeof(payload->'subject') is not distinct from 'string'
      and jsonb_typeof(payload->'scope') is not distinct from 'string'
      and jsonb_typeof(payload->'body') is not distinct from 'string'
      and jsonb_typeof(payload->'explanation') is not distinct from 'string'
      and case when payload->>'questionStyle' = 'open' then true else
        jsonb_typeof(payload->'answer') is not distinct from 'number'
        and coalesce(payload->>'answer','') in ('0','1','2','3')
        and case when jsonb_typeof(payload->'options') = 'array' then
          jsonb_array_length(payload->'options') = 4 and
          not jsonb_path_exists(payload,'$.options[*] ? (@.type() != "string")')
        else false end
      end
    )
  );

create or replace function public.list_public_exercises() returns table(payload jsonb, author text)
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id',material.id,'type','exercicio','title',material.payload->>'title',
    'subject',material.payload->>'subject','scope',material.payload->>'scope',
    'body',material.payload->>'body','options',material.payload->'options',
    'questionStyle',material.payload->>'questionStyle','format',material.payload->>'format',
    'sourceTitle',material.payload->>'sourceTitle'
  ), person.username
  from public.personal_materials material
  join public.flight_profiles person on person.user_id = material.user_id
  where auth.uid() is not null and material.public_exercise
  order by material.created_at desc,material.id;
$$;

create function public.read_public_exercise_solution(exercise uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'answer',material.payload->'answer','explanation',material.payload->'explanation'
  )
  from public.personal_materials material
  where auth.uid() is not null and material.id = exercise and material.public_exercise;
$$;

create function public.read_public_exercise_illustrations(exercise uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select material.payload->'questionImages' from public.personal_materials material
  where auth.uid() is not null and material.id = exercise and material.public_exercise;
$$;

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
    on conflict (user_id,exercise_id) do update set answer=excluded.answer;
  return jsonb_build_object('answer',question->'answer','explanation',question->'explanation');
end;
$$;

revoke all on function public.read_public_exercise_solution(uuid), public.read_public_exercise_illustrations(uuid) from public,anon,authenticated;
grant execute on function public.read_public_exercise_solution(uuid), public.read_public_exercise_illustrations(uuid) to authenticated;

commit;
