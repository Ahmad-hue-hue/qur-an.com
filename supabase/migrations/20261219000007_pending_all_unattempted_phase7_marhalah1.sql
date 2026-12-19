-- Return unattempted Marhalah 1 students with 1.7 registration numbers to
-- pending. Their 1.7 number is assigned after their first submitted exercise.
do $$
declare
  v_pending integer := 0;
begin
  if exists (
    select 1 from public.app_settings
    where key = 'registration_phase7_pending_marhalah1_v2_done'
      and value = 'true'
  ) then
    raise notice 'Phase 7 Marhalah 1 pending cleanup was already applied.';
    return;
  end if;

  update public.profiles p
  set registration_number = null,
      registration_phase_number = 7
  where p.role = 'student'
    and coalesce(p.current_marhalah, 1) = 1
    and p.registration_number ~ '^1\.7\.\d+[A-Z]$'
    and p.has_attempted_exercise = false
    and not exists (
      select 1
      from public.exercise_submissions es
      where es.student_id = p.id
        and es.submitted_at is not null
    )
    and not exists (
      select 1
      from public.marhalah_attempt_history h
      where h.student_id = p.id
    );

  get diagnostics v_pending = row_count;
  raise notice 'Returned % unattempted Marhalah 1 students with 1.7 numbers to pending.',
    v_pending;

  insert into public.app_settings (key, value)
  values ('registration_phase7_pending_marhalah1_v2_done', 'true')
  on conflict (key) do update set value = excluded.value;
end;
$$;
