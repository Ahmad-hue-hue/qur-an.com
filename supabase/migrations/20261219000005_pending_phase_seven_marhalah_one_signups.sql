-- Keep Phase 7 Marhalah 1 students pending until their first assignment is
-- submitted, including accounts numbered prematurely by the old signup flow.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (
    id, first_name, last_name, phone, role, gender, current_marhalah,
    email, registration_number
  )
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'first_name', ''),
    coalesce(new.raw_user_meta_data ->> 'last_name', ''),
    nullif(new.raw_user_meta_data ->> 'phone', ''),
    coalesce(new.raw_user_meta_data ->> 'role', 'student'),
    nullif(new.raw_user_meta_data ->> 'gender', ''),
    1,
    new.email,
    null
  );

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

do $$
declare
  v_pending integer := 0;
begin
  if exists (
    select 1 from public.app_settings
    where key = 'registration_phase7_pending_marhalah1_done'
      and value = 'true'
  ) then
    raise notice 'Phase 7 pending-registration repair was already applied.';
    return;
  end if;

  -- If the previous restoration script left the configured setting at its
  -- erroneous fallback of 6, put it back to the confirmed active phase 7.
  if exists (
    select 1 from public.app_settings
    where key in ('registration_phase_restore_done', 'registration_phase_restore_v2_done')
      and value = 'true'
  ) and public.get_registration_phase_number() = 6 then
    update public.app_settings
    set value = '7'
    where key = 'registration_phase_number';
  end if;

  -- Both 1.6 and 1.7 numbers were assigned before the first-assignment
  -- workflow was corrected. Reset untouched Marhalah 1 accounts to pending;
  -- save phase 7 so their first submitted assignment receives 1.7.N[A|B].
  update public.profiles p
  set registration_number = null,
      registration_phase_number = 7
  where p.role = 'student'
    and coalesce(p.current_marhalah, 1) = 1
    and p.has_attempted_exercise = false
    and p.registration_number ~ '^1\.(6|7)\.\d+[A-Z]$'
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
  raise notice 'Returned % untouched Marhalah 1 students with a premature 1.6 or 1.7 number to pending.',
    v_pending;

  insert into public.app_settings (key, value)
  values ('registration_phase7_pending_marhalah1_done', 'true')
  on conflict (key) do update set value = excluded.value;
end;
$$;
