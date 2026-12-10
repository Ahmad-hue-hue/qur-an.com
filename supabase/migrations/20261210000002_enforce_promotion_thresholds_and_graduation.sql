-- Enforce fixed passing scores for each stage transition and record graduation.
alter table public.profiles
  add column if not exists is_graduated boolean not null default false;

update public.marhalahs
set unlock_threshold = case number
  when 2 then 50
  when 3 then 60
  when 4 then 60
  else unlock_threshold
end
where number in (2, 3, 4);

-- Recognize existing fourth-stage students who already meet the graduation
-- requirements without changing or resetting any of their submitted work.
update public.profiles p
set is_graduated = true
from public.marhalahs m
where p.role = 'student'
  and p.current_marhalah = 4
  and p.is_graduated = false
  and m.number = 4
  and public.marhalah_exercises_completed(p.id, m.id)
  and exists (
    select 1
    from public.exam_submissions es
    join public.exams ex on ex.id = es.exam_id
    where es.student_id = p.id
      and ex.marhalah_id = m.id
      and es.submitted_at is not null
      and es.is_current = true
  )
  and exists (
    select 1 from public.manual_scores ms
    where ms.student_id = p.id
      and ms.marhalah_id = m.id
      and ms.type = 'halaqah'
      and ms.is_current = true
  )
  and exists (
    select 1 from public.manual_scores ms
    where ms.student_id = p.id
      and ms.marhalah_id = m.id
      and ms.type = 'tadreeb'
      and ms.is_current = true
  )
  and public.calculate_final_score(p.id, m.id) >= 60;

create or replace function public.can_promote_student(p_student_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_current smallint;
  v_marhalah_id bigint;
  v_next_id bigint;
  v_exam_done boolean;
  v_has_halaqah boolean;
  v_has_tadreeb boolean;
  v_score numeric;
  v_required_score numeric;
begin
  if p_student_id is null then
    return false;
  end if;

  select current_marhalah into v_current
  from public.profiles
  where id = p_student_id
    and role = 'student'
    and is_graduated = false;

  if v_current is null or v_current not between 1 and 3 then
    return false;
  end if;

  select id into v_marhalah_id
  from public.marhalahs
  where number = v_current;
  if v_marhalah_id is null then
    return false;
  end if;

  if not exists (
    select 1 from public.exercises where marhalah_id = v_marhalah_id
  ) or not public.marhalah_exercises_completed(p_student_id, v_marhalah_id) then
    return false;
  end if;

  select id into v_next_id
  from public.marhalahs
  where number = v_current + 1;
  if v_next_id is null then
    return false;
  end if;

  select exists (
    select 1
    from public.exam_submissions es
    join public.exams ex on ex.id = es.exam_id
    where es.student_id = p_student_id
      and ex.marhalah_id = v_marhalah_id
      and es.submitted_at is not null
      and es.is_current = true
  ) into v_exam_done;
  if not v_exam_done then
    return false;
  end if;

  select exists (
    select 1 from public.manual_scores
    where student_id = p_student_id
      and marhalah_id = v_marhalah_id
      and type = 'halaqah'
      and is_current = true
  ) into v_has_halaqah;
  select exists (
    select 1 from public.manual_scores
    where student_id = p_student_id
      and marhalah_id = v_marhalah_id
      and type = 'tadreeb'
      and is_current = true
  ) into v_has_tadreeb;
  if not v_has_halaqah or not v_has_tadreeb then
    return false;
  end if;

  v_score := public.calculate_final_score(p_student_id, v_marhalah_id);
  v_required_score := case when v_current = 1 then 50 else 60 end;
  return v_score is not null and v_score >= v_required_score;
end;
$$;

revoke all on function public.can_promote_student(uuid) from public, anon;
grant execute on function public.can_promote_student(uuid) to authenticated, service_role;

create or replace function public.maybe_promote_student(p_student_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current smallint;
  v_attempt smallint;
  v_is_graduated boolean;
  v_marhalah_id bigint;
  v_next_id bigint;
  v_exercise_count integer;
  v_exercise_complete boolean;
  v_exam_done boolean;
  v_has_halaqah boolean;
  v_has_tadreeb boolean;
  v_breakdown record;
  v_required_score numeric;
  v_pass boolean;
begin
  if p_student_id is null then
    return false;
  end if;

  select current_marhalah, marhalah_attempt, is_graduated
  into v_current, v_attempt, v_is_graduated
  from public.profiles
  where id = p_student_id
    and role = 'student';

  if v_current is null or v_current not between 1 and 4 or v_is_graduated then
    return false;
  end if;

  select id into v_marhalah_id
  from public.marhalahs
  where number = v_current;
  if v_marhalah_id is null then
    return false;
  end if;

  select count(*)::integer into v_exercise_count
  from public.exercises
  where marhalah_id = v_marhalah_id;
  if v_exercise_count = 0 then
    return false;
  end if;

  select exists (
    select 1
    from public.exam_submissions es
    join public.exams ex on ex.id = es.exam_id
    where es.student_id = p_student_id
      and ex.marhalah_id = v_marhalah_id
      and es.submitted_at is not null
      and es.is_current = true
  ) into v_exam_done;
  if not v_exam_done then
    return false;
  end if;

  v_exercise_complete := public.marhalah_exercises_completed(p_student_id, v_marhalah_id);

  select exists (
    select 1 from public.manual_scores
    where student_id = p_student_id
      and marhalah_id = v_marhalah_id
      and type = 'halaqah'
      and is_current = true
  ) into v_has_halaqah;
  select exists (
    select 1 from public.manual_scores
    where student_id = p_student_id
      and marhalah_id = v_marhalah_id
      and type = 'tadreeb'
      and is_current = true
  ) into v_has_tadreeb;

  select * into v_breakdown
  from public.calculate_final_score_breakdown(p_student_id, v_marhalah_id);

  v_required_score := case when v_current = 1 then 50 else 60 end;
  v_pass := v_exercise_complete
    and v_has_halaqah
    and v_has_tadreeb
    and v_breakdown.final_score is not null
    and v_breakdown.final_score >= v_required_score;

  if v_pass and v_current = 4 then
    update public.profiles
    set is_graduated = true
    where id = p_student_id
      and current_marhalah = 4
      and is_graduated = false;
    return found;
  end if;

  if v_pass then
    select id into v_next_id
    from public.marhalahs
    where number = v_current + 1;
    if v_next_id is null then
      return false;
    end if;

    perform public.reset_marhalah_progress(p_student_id, v_next_id);
    update public.profiles
    set current_marhalah = v_current + 1
    where id = p_student_id
      and current_marhalah = v_current
      and is_graduated = false;
    return found;
  end if;

  -- Before graduation tracking existed, stage 4 had no next-stage transition
  -- and its incomplete/low-scoring submissions were left intact. Keep that
  -- behavior: below 60% means not graduated, without resetting stage 4 work.
  if v_current = 4 then
    return false;
  end if;

  insert into public.marhalah_attempt_history (
    student_id, marhalah_id, attempt_number,
    exercise_pct, exam_pct, halaqah_pct, tadreeb_pct, final_score, passed,
    exercises_complete
  ) values (
    p_student_id, v_marhalah_id, v_attempt,
    v_breakdown.exercise_pct, v_breakdown.exam_pct,
    v_breakdown.halaqah_pct, v_breakdown.tadreeb_pct,
    v_breakdown.final_score, false,
    v_exercise_complete
  );

  perform public.reset_marhalah_progress(p_student_id, v_marhalah_id);
  update public.profiles
  set marhalah_attempt = marhalah_attempt + 1
  where id = p_student_id;

  return false;
end;
$$;

revoke all on function public.maybe_promote_student(uuid) from public, anon;
grant execute on function public.maybe_promote_student(uuid) to authenticated, service_role;
