-- Correct registration phase segments from per-student saved history.
-- Marhalah 1 students numbered before the first-assignment rule was deployed
-- are returned to pending when they have never submitted an assignment.

do $$
declare
  v_current_phase integer := public.get_registration_phase_number();
  v_recovered integer := 0;
  v_pending integer := 0;
begin
  if exists (
    select 1 from public.app_settings
    where key = 'registration_phase_restore_v3_done'
      and value = 'true'
  ) then
    raise notice 'Registration number repair was already applied.';
    return;
  end if;

  -- The previous repair used 6 as a fallback and also changed this setting.
  -- Phase 7 is the active registration phase confirmed for this project.
  if exists (
    select 1 from public.app_settings
    where key in ('registration_phase_restore_done', 'registration_phase_restore_v2_done')
      and value = 'true'
  ) and v_current_phase = 6 then
    update public.app_settings
    set value = '7'
    where key = 'registration_phase_number';
    v_current_phase := 7;
  end if;

  -- Saved attempt history is the strongest per-student record. Archived
  -- submission rows provide a fallback where no attempt summary exists.
  with phase_candidates as (
    select student_id, registration_phase_number, 2 as evidence_priority
    from public.marhalah_attempt_history
    where registration_phase_number is not null
    union all
    select student_id, registration_phase_number, 1 as evidence_priority
    from public.exercise_submissions
    where is_current = false and registration_phase_number is not null
    union all
    select student_id, registration_phase_number, 1 as evidence_priority
    from public.exam_submissions
    where is_current = false and registration_phase_number is not null
    union all
    select student_id, registration_phase_number, 1 as evidence_priority
    from public.manual_scores
    where is_current = false and registration_phase_number is not null
    union all
    select student_id, registration_phase_number, 1 as evidence_priority
    from public.topic_completions
    where is_current = false and registration_phase_number is not null
  ), phase_votes as (
    select student_id, registration_phase_number, evidence_priority,
      count(*) as vote_count
    from phase_candidates
    group by student_id, registration_phase_number, evidence_priority
  ), saved_phase as (
    select distinct on (student_id)
      student_id, registration_phase_number
    from phase_votes
    order by student_id, evidence_priority desc, vote_count desc,
      registration_phase_number desc
  )
  update public.profiles p
  set registration_phase_number = s.registration_phase_number,
      registration_number = case
        when p.registration_number ~ '^\d+\.\d+\.\d+[A-Z]$'
          then split_part(p.registration_number, '.', 1)
            || '.' || s.registration_phase_number::text || '.'
            || split_part(p.registration_number, '.', 3)
        else p.registration_number
      end
  from saved_phase s
  where p.id = s.student_id
    and p.role = 'student'
    and (
      p.registration_phase_number is distinct from s.registration_phase_number
      or (
        p.registration_number ~ '^\d+\.\d+\.\d+[A-Z]$'
        and substring(p.registration_number from '^\d+\.(\d+)\.')::integer
          is distinct from s.registration_phase_number
      )
    );

  get diagnostics v_recovered = row_count;

  -- A number was prematurely assigned by the older signup trigger. Return
  -- only untouched Marhalah 1 signups to pending and save the active phase
  -- for assignment when their first exercise is submitted. Higher stages,
  -- and anyone with submitted work or a saved attempt, are not changed here.
  update public.profiles p
  set registration_number = null,
      registration_phase_number = v_current_phase
  where p.role = 'student'
    and coalesce(p.current_marhalah, 1) = 1
    and p.has_attempted_exercise = false
    and p.registration_number ~ '^1\.6\.\d+[A-Z]$'
    and not exists (
      select 1 from public.exercise_submissions es
      where es.student_id = p.id
    )
    and not exists (
      select 1 from public.marhalah_attempt_history h
      where h.student_id = p.id
    );

  get diagnostics v_pending = row_count;
  raise notice 'Recovered phase values for % students; returned % untouched Marhalah 1 students with a premature 1.6 number to pending.',
    v_recovered, v_pending;

  insert into public.app_settings (key, value)
  values ('registration_phase_restore_v3_done', 'true')
  on conflict (key) do update set value = excluded.value;
end;
$$;
