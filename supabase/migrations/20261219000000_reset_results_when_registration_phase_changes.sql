-- Starting a new registration phase begins a clean results cycle for every
-- existing student. Preserve each stage's current marks in attempt history,
-- archive submissions (including drafts), then restart active work in place.

alter table public.marhalah_attempt_history
  add column if not exists registration_phase_number integer;

alter table public.marhalah_attempt_history
  alter column registration_phase_number
  set default public.get_registration_phase_number();

update public.marhalah_attempt_history h
set registration_phase_number = coalesce(
  substring(p.registration_number from '^\d+\.(\d+)\.')::integer,
  public.get_registration_phase_number()
)
from public.profiles p
where p.id = h.student_id
  and h.registration_phase_number is null;

alter table public.exercise_submissions
  add column if not exists registration_phase_number integer not null default public.get_registration_phase_number();
alter table public.exam_submissions
  add column if not exists registration_phase_number integer not null default public.get_registration_phase_number();
alter table public.manual_scores
  add column if not exists registration_phase_number integer not null default public.get_registration_phase_number();
alter table public.topic_completions
  add column if not exists registration_phase_number integer not null default public.get_registration_phase_number();

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.exercise_submissions'::regclass
      and conname = 'exercise_submissions_student_exercise_attempt_key'
  ) then
    alter table public.exercise_submissions
      drop constraint exercise_submissions_student_exercise_attempt_key;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.exercise_submissions'::regclass
      and conname = 'exercise_submissions_student_exercise_phase_attempt_key'
  ) then
    alter table public.exercise_submissions
      add constraint exercise_submissions_student_exercise_phase_attempt_key
      unique (student_id, exercise_id, registration_phase_number, attempt_number);
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.exam_submissions'::regclass
      and conname = 'exam_submissions_student_exam_attempt_key'
  ) then
    alter table public.exam_submissions
      drop constraint exam_submissions_student_exam_attempt_key;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.exam_submissions'::regclass
      and conname = 'exam_submissions_student_exam_phase_attempt_key'
  ) then
    alter table public.exam_submissions
      add constraint exam_submissions_student_exam_phase_attempt_key
      unique (student_id, exam_id, registration_phase_number, attempt_number);
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.manual_scores'::regclass
      and conname = 'manual_scores_student_marhalah_type_attempt_key'
  ) then
    alter table public.manual_scores
      drop constraint manual_scores_student_marhalah_type_attempt_key;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.manual_scores'::regclass
      and conname = 'manual_scores_student_marhalah_type_phase_attempt_key'
  ) then
    alter table public.manual_scores
      add constraint manual_scores_student_marhalah_type_phase_attempt_key
      unique (student_id, marhalah_id, type, registration_phase_number, attempt_number);
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.topic_completions'::regclass
      and conname = 'topic_completions_student_topic_attempt_key'
  ) then
    alter table public.topic_completions
      drop constraint topic_completions_student_topic_attempt_key;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.topic_completions'::regclass
      and conname = 'topic_completions_student_topic_phase_attempt_key'
  ) then
    alter table public.topic_completions
      add constraint topic_completions_student_topic_phase_attempt_key
      unique (student_id, topic_id, registration_phase_number, attempt_number);
  end if;
end;
$$;

create or replace function public.set_registration_phase_number(p_phase_number integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_phase integer;
  v_student_phase integer;
  v_students_need_phase_migration boolean;
  v_student record;
  v_marhalah record;
  v_breakdown record;
  v_exercises_complete boolean;
  v_exam_done boolean;
  v_has_halaqah boolean;
  v_has_tadreeb boolean;
  v_has_activity boolean;
  v_passed boolean;
begin
  if not public.is_admin() then
    raise exception 'Admin only';
  end if;
  if p_phase_number is null or p_phase_number < 0 or p_phase_number > 2147483647 then
    raise exception 'Registration phase number must be a non-negative whole number';
  end if;

  perform pg_advisory_xact_lock(hashtext('registration_phase_change'));
  v_old_phase := public.get_registration_phase_number();
  select exists (
    select 1
    from public.profiles p
    where p.role = 'student'
      and coalesce(
        substring(p.registration_number from '^\d+\.(\d+)\.')::integer,
        -1
      ) <> p_phase_number
  ) into v_students_need_phase_migration;

  if p_phase_number = v_old_phase and not v_students_need_phase_migration then
    return p_phase_number;
  end if;

  -- Snapshot every stage with current student work. A student can have
  -- partial answers, so activity is checked independently of completion.
  for v_student in
    select id, current_marhalah, marhalah_attempt, registration_number
    from public.profiles
    where role = 'student'
    order by id
  loop
    v_student_phase := coalesce(
      substring(v_student.registration_number from '^\d+\.(\d+)\.')::integer,
      v_old_phase
    );

    -- The old setting applied to new registrations only, so existing
    -- students may still carry the phase they originally registered in.
    update public.exercise_submissions set registration_phase_number = v_student_phase
    where student_id = v_student.id and is_current;
    update public.exam_submissions set registration_phase_number = v_student_phase
    where student_id = v_student.id and is_current;
    update public.manual_scores set registration_phase_number = v_student_phase
    where student_id = v_student.id and is_current;
    update public.topic_completions set registration_phase_number = v_student_phase
    where student_id = v_student.id and is_current;

    for v_marhalah in
      select id, number from public.marhalahs order by number
    loop
      select exists (
        select 1 from public.exercise_submissions s
        join public.exercises e on e.id = s.exercise_id
        where s.student_id = v_student.id and e.marhalah_id = v_marhalah.id
          and s.is_current
      ) or exists (
        select 1 from public.exam_submissions s
        join public.exams e on e.id = s.exam_id
        where s.student_id = v_student.id and e.marhalah_id = v_marhalah.id
          and s.is_current
      ) or exists (
        select 1 from public.manual_scores s
        where s.student_id = v_student.id and s.marhalah_id = v_marhalah.id
          and s.is_current
      ) or exists (
        select 1 from public.topic_completions c
        join public.topics t on t.id = c.topic_id
        where c.student_id = v_student.id and t.marhalah_id = v_marhalah.id
          and c.is_current
      ) into v_has_activity;

      if v_has_activity then
        select * into v_breakdown
        from public.calculate_final_score_breakdown(v_student.id, v_marhalah.id);

        v_exercises_complete := public.marhalah_exercises_completed(v_student.id, v_marhalah.id);
        select exists (
          select 1 from public.exam_submissions es
          join public.exams ex on ex.id = es.exam_id
          where es.student_id = v_student.id and ex.marhalah_id = v_marhalah.id
            and es.submitted_at is not null and es.is_current
        ) into v_exam_done;
        select exists (
          select 1 from public.manual_scores
          where student_id = v_student.id and marhalah_id = v_marhalah.id
            and type = 'halaqah' and is_current
        ) into v_has_halaqah;
        select exists (
          select 1 from public.manual_scores
          where student_id = v_student.id and marhalah_id = v_marhalah.id
            and type = 'tadreeb' and is_current
        ) into v_has_tadreeb;

        v_passed := v_marhalah.number < v_student.current_marhalah
          or (
            v_exercises_complete and v_exam_done and v_has_halaqah and v_has_tadreeb
            and v_breakdown.final_score >= case when v_marhalah.number = 1 then 50 else 60 end
          );

        insert into public.marhalah_attempt_history (
          student_id, marhalah_id, attempt_number,
          exercise_pct, exam_pct, halaqah_pct, tadreeb_pct, final_score,
          passed, exercises_complete, concluded_at, registration_phase_number
        ) values (
          v_student.id, v_marhalah.id,
          case when v_marhalah.number = v_student.current_marhalah
            then coalesce(v_student.marhalah_attempt, 1) else 1 end,
          v_breakdown.exercise_pct, v_breakdown.exam_pct,
          v_breakdown.halaqah_pct, v_breakdown.tadreeb_pct, v_breakdown.final_score,
          v_passed, v_exercises_complete, now(), v_student_phase
        );
      end if;

      perform public.reset_marhalah_progress(v_student.id, v_marhalah.id);
    end loop;
  end loop;

  -- Reserve fresh registration sequences beyond any existing numbers for
  -- this phase, then move every active student into the newly selected phase.
  with existing_max as (
    select current_marhalah, gender,
      coalesce(max(regexp_replace(split_part(registration_number, '.', 3), '[A-Z]$', '')::integer), 0) as max_seq
    from public.profiles
    where registration_number ~ ('^[0-9]+\.' || p_phase_number::text || '\.[0-9]+[A-Z]$')
    group by current_marhalah, gender
  ), ranked as (
    select p.id, p.current_marhalah, p.gender,
      coalesce(x.max_seq, 0) + row_number() over (
        partition by p.current_marhalah, p.gender order by p.created_at, p.id
      ) as sequence_number
    from public.profiles p
    left join existing_max x
      on x.current_marhalah = p.current_marhalah
      and x.gender is not distinct from p.gender
    where p.role = 'student'
  )
  update public.profiles p
  set registration_number = r.current_marhalah::text || '.' || p_phase_number::text || '.'
      || r.sequence_number::text || case when r.gender = 'female' then 'B' else 'A' end,
      marhalah_attempt = 1
  from ranked r
  where p.id = r.id;

  insert into public.app_settings (key, value)
  values ('registration_phase_number', p_phase_number::text)
  on conflict (key) do update set value = excluded.value;

  return p_phase_number;
end;
$$;

revoke all on function public.set_registration_phase_number(integer) from public, anon;
grant execute on function public.set_registration_phase_number(integer) to authenticated, service_role;



-- A review URL is scoped to the active registration phase, so repeated
-- attempt numbers from archived phases cannot be combined with new answers.
-- Lets a student review exactly what they answered on a specific past
-- (or current) attempt of a marhalah: every exercise's answers/grades, the
-- exam's answers/grades, halaqah/tadreeb marks, and which topics were
-- completed. Scoped to attempt_number regardless of is_current, since the
-- whole point is looking at a specific numbered attempt on purpose.
create or replace function public.get_student_attempt_review (
  p_marhalah_number integer,
  p_attempt_number smallint
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_student_id uuid := auth.uid();
  v_marhalah_id bigint;
  v_exercises jsonb;
  v_exam jsonb;
  v_halaqah jsonb;
  v_tadreeb jsonb;
  v_topics_total int;
  v_topics_completed int;
begin
  if v_student_id is null then
    raise exception 'Not authenticated';
  end if;

  select id into v_marhalah_id
  from public.marhalahs
  where number = p_marhalah_number;

  if not found then
    raise exception 'Marḥalah not found';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', e.id,
        'title', e.title,
        'score', es.score,
        'max_score', es.max_score,
        'submitted_at', es.submitted_at,
        'questions', (
          select coalesce(
            jsonb_agg(
              jsonb_build_object(
                'id', q.id,
                'text', q.text,
                'arabic_text', q.arabic_text,
                'type', q.type,
                'options', q.options,
                'correct_answer', q.correct_answer,
                'order', q."order",
                'answer_text', g.answer_text,
                'score', g.score,
                'max_score', g.max_score,
                'feedback', g.feedback
              )
              order by q."order"
            ),
            '[]'::jsonb
          )
          from public.questions q
          left join public.exercise_answer_grades g
            on g.question_id = q.id and g.submission_id = es.id
          where q.exercise_id = e.id
        )
      )
      order by e.id
    ),
    '[]'::jsonb
  )
  into v_exercises
  from public.exercise_submissions es
  join public.exercises e on e.id = es.exercise_id
  where es.student_id = v_student_id
    and es.attempt_number = p_attempt_number
    and es.registration_phase_number = public.get_registration_phase_number()
    and e.marhalah_id = v_marhalah_id;

  select jsonb_build_object(
    'id', ex.id,
    'title', ex.title,
    'score', es.score,
    'max_score', es.max_score,
    'submitted_at', es.submitted_at,
    'questions', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', q.id,
            'text', q.text,
            'arabic_text', q.arabic_text,
            'type', q.type,
            'options', q.options,
            'correct_answer', q.correct_answer,
            'order', q."order",
            'answer_text', g.answer_text,
            'score', g.score,
            'max_score', g.max_score,
            'feedback', g.feedback
          )
          order by q."order"
        ),
        '[]'::jsonb
      )
      from public.questions q
      left join public.exam_answer_grades g
        on g.question_id = q.id and g.submission_id = es.id
      where q.exam_id = ex.id
    )
  )
  into v_exam
  from public.exam_submissions es
  join public.exams ex on ex.id = es.exam_id
  where es.student_id = v_student_id
    and es.attempt_number = p_attempt_number
    and es.registration_phase_number = public.get_registration_phase_number()
    and ex.marhalah_id = v_marhalah_id
  limit 1;

  select jsonb_build_object('score', score, 'max_score', max_score)
  into v_halaqah
  from public.manual_scores
  where student_id = v_student_id
    and marhalah_id = v_marhalah_id
    and type = 'halaqah'
    and attempt_number = p_attempt_number
    and registration_phase_number = public.get_registration_phase_number();

  select jsonb_build_object('score', score, 'max_score', max_score)
  into v_tadreeb
  from public.manual_scores
  where student_id = v_student_id
    and marhalah_id = v_marhalah_id
    and type = 'tadreeb'
    and attempt_number = p_attempt_number
    and registration_phase_number = public.get_registration_phase_number();

  select count(*) into v_topics_total
  from public.topics
  where marhalah_id = v_marhalah_id
    and is_published = true;

  select count(*) into v_topics_completed
  from public.topic_completions tc
  join public.topics t on t.id = tc.topic_id
  where tc.student_id = v_student_id
    and tc.attempt_number = p_attempt_number
    and tc.registration_phase_number = public.get_registration_phase_number()
    and t.marhalah_id = v_marhalah_id;

  return jsonb_build_object(
    'marhalah_number', p_marhalah_number,
    'attempt_number', p_attempt_number,
    'exercises', v_exercises,
    'exam', v_exam,
    'halaqah', v_halaqah,
    'tadreeb', v_tadreeb,
    'topics_total', v_topics_total,
    'topics_completed', v_topics_completed
  );
end;
$$;

revoke all on function public.get_student_attempt_review (integer, smallint) from public, anon;
grant execute on function public.get_student_attempt_review (integer, smallint) to authenticated, service_role;


-- Keep manual scoring and topic completion writes aligned with the new
-- phase-aware attempt keys.
create or replace function public.upsert_manual_score (
  p_student_id uuid,
  p_marhalah_id bigint,
  p_type text,
  p_score numeric,
  p_max_score numeric,
  p_notes text default ''
)
returns public.manual_scores
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt_number smallint;
  v_result public.manual_scores;
begin
  if not public.is_staff() then
    raise exception 'Staff only';
  end if;

  if p_type not in ('halaqah', 'tadreeb') then
    raise exception 'Invalid manual score type';
  end if;

  select marhalah_attempt into v_attempt_number
  from public.profiles
  where id = p_student_id and role = 'student';

  if v_attempt_number is null then
    raise exception 'Student not found';
  end if;

  -- Archive a stale current row only if it belongs to an OLDER attempt
  -- (shouldn't normally happen - reset_marhalah_progress archives on every
  -- attempt transition - but guards against it regardless). Editing the
  -- mark again within the SAME attempt must update in place, not insert a
  -- second row for that attempt (which would violate the unique
  -- constraint on (student_id, marhalah_id, type, attempt_number)).
  update public.manual_scores
  set is_current = false
  where student_id = p_student_id
    and marhalah_id = p_marhalah_id
    and type = p_type
    and is_current = true
    and attempt_number <> v_attempt_number;

  insert into public.manual_scores (
    student_id, marhalah_id, type, score, max_score, notes, attempt_number, is_current
  ) values (
    p_student_id, p_marhalah_id, p_type, p_score, p_max_score, coalesce(p_notes, ''), v_attempt_number, true
  )
  on conflict (student_id, marhalah_id, type, registration_phase_number, attempt_number)
  do update set
    score = excluded.score,
    max_score = excluded.max_score,
    notes = excluded.notes,
    updated_at = now(),
    is_current = true
  returning * into v_result;

  return v_result;
end;
$$;

create or replace function public.mark_topic_complete (p_topic_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student_id uuid := auth.uid();
  v_attempt_number smallint;
begin
  if v_student_id is null then
    raise exception 'Not authenticated';
  end if;

  select marhalah_attempt into v_attempt_number
  from public.profiles
  where id = v_student_id;

  insert into public.topic_completions (student_id, topic_id, attempt_number)
  values (v_student_id, p_topic_id, v_attempt_number)
  on conflict (student_id, topic_id, registration_phase_number, attempt_number) do nothing;
end;
$$;

revoke all on function public.upsert_manual_score (uuid, bigint, text, numeric, numeric, text) from public, anon;
grant execute on function public.upsert_manual_score (uuid, bigint, text, numeric, numeric, text) to authenticated, service_role;
revoke all on function public.mark_topic_complete (bigint) from public, anon;
grant execute on function public.mark_topic_complete (bigint) to authenticated, service_role;


-- Read the conclusion record from the active phase only.
create or replace function public.submit_exam (
  p_exam_id bigint,
  p_answers jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student_id uuid := auth.uid();
  ex record;
  profile record;
  q record;
  status_val text;
  submission record;
  auto_score numeric := 0;
  v_max_score numeric := 0;
  answer_text text;
  deadline timestamptz;
  v_grading_status text := 'complete';
  has_manual boolean := false;
  v_attempt_before smallint;
  v_history record;
  v_current_after smallint;
  v_outcome text;
begin
  if v_student_id is null then
    raise exception 'Not authenticated';
  end if;

  select * into profile from public.profiles where id = v_student_id;
  if not found then
    raise exception 'Profile not found';
  end if;

  v_attempt_before := profile.marhalah_attempt;

  select * into ex from public.exams where id = p_exam_id;
  if not found then
    raise exception 'Exam not found';
  end if;

  if ex.marhalah_id <> (
    select id from public.marhalahs where number = profile.current_marhalah
  ) then
    raise exception 'This exam belongs to a different Marḥalah than your current stage.';
  end if;

  if not public.marhalah_topics_completed(v_student_id, ex.marhalah_id) then
    raise exception 'Complete all topics in this Marḥalah before taking the exam.';
  end if;

  select * into submission
  from public.exam_submissions
  where student_id = v_student_id
    and exam_id = p_exam_id
    and is_current = true;

  if not found then
    raise exception 'Start the exam before submitting';
  end if;

  if submission.submitted_at is not null then
    raise exception 'Already submitted';
  end if;

  status_val := public.get_assessment_status(ex.start_date, ex.end_date, false);
  if status_val <> 'open' then
    raise exception 'Exam is %', status_val;
  end if;

  deadline := submission.started_at + make_interval(mins => ex.duration_minutes);
  if now() > deadline then
    raise exception 'Exam time has expired';
  end if;

  for q in
    select * from public.questions
    where exam_id = p_exam_id
    order by "order"
  loop
    v_max_score := v_max_score + q.max_score;
    answer_text := coalesce(p_answers ->> q.id::text, '');

    if public.question_requires_manual(q.type) then
      has_manual := true;
    elsif q.type = 'mcq'
      and public.normalize_mcq_answer(answer_text) = public.normalize_mcq_answer(q.correct_answer) then
      auto_score := auto_score + q.max_score;
    elsif q.type = 'true_false'
      and public.normalize_answer(answer_text) = public.normalize_answer(q.correct_answer) then
      auto_score := auto_score + q.max_score;
    end if;
  end loop;

  if has_manual then
    v_grading_status := 'pending_manual';
  end if;

  -- Write the per-question grades first, while the submission row is still
  -- guaranteed to exist (submitted_at not yet set, so the promotion/reset
  -- trigger hasn't fired for this submission).
  for q in
    select * from public.questions
    where exam_id = p_exam_id
    order by "order"
  loop
    answer_text := coalesce(p_answers ->> q.id::text, '');

    if public.question_requires_manual(q.type) then
      insert into public.exam_answer_grades (
        submission_id, question_id, answer_text, max_score, score
      )
      values (submission.id, q.id, answer_text, q.max_score, null);
    elsif q.type = 'mcq'
      and public.normalize_mcq_answer(answer_text) = public.normalize_mcq_answer(q.correct_answer) then
      insert into public.exam_answer_grades (
        submission_id, question_id, answer_text, max_score, score, graded_at
      )
      values (submission.id, q.id, answer_text, q.max_score, q.max_score, now());
    elsif q.type = 'true_false'
      and public.normalize_answer(answer_text) = public.normalize_answer(q.correct_answer) then
      insert into public.exam_answer_grades (
        submission_id, question_id, answer_text, max_score, score, graded_at
      )
      values (submission.id, q.id, answer_text, q.max_score, q.max_score, now());
    else
      insert into public.exam_answer_grades (
        submission_id, question_id, answer_text, max_score, score, graded_at
      )
      values (submission.id, q.id, answer_text, q.max_score, 0, now());
    end if;
  end loop;

  -- Mark the submission as submitted last - this fires the promotion/reset
  -- trigger, which may archive this exam_submissions row if the attempt
  -- fails (exam_answer_grades rows stay put either way now).
  update public.exam_submissions
  set answers = p_answers,
      score = auto_score,
      max_score = v_max_score,
      grading_status = v_grading_status,
      submitted_at = now()
  where id = submission.id;

  -- The promotion/reset trigger has now fired synchronously above. Work out
  -- what it decided so the student gets immediate, clear feedback instead
  -- of discovering a reset later on the results page.
  select current_marhalah into v_current_after
  from public.profiles
  where id = v_student_id;

  select * into v_history
  from public.marhalah_attempt_history
  where student_id = v_student_id
    and marhalah_id = ex.marhalah_id
    and attempt_number = v_attempt_before
    and registration_phase_number = public.get_registration_phase_number()
  order by concluded_at desc
  limit 1;

  if found then
    v_outcome := 'reset';
  elsif v_current_after > profile.current_marhalah then
    v_outcome := 'passed';
  else
    v_outcome := 'pending';
  end if;

  return jsonb_build_object(
    'score', auto_score,
    'max_score', v_max_score,
    'grading_status', v_grading_status,
    'outcome', v_outcome,
    'final_score', v_history.final_score,
    'exercise_pct', v_history.exercise_pct,
    'halaqah_pct', v_history.halaqah_pct,
    'tadreeb_pct', v_history.tadreeb_pct,
    'exercises_complete', v_history.exercises_complete
  );
end;
$$;
