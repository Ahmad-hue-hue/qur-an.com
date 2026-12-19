-- Phase 7 Marhalah 1 registration numbers are assigned only after the
-- student submits an assignment. Use submission rows as the source of truth;
-- legacy attempt flags/history must not prevent an unsubmitted student from
-- returning to pending.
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

insert into public.app_settings (key, value)
values ('registration_phase_number', '7')
on conflict (key) do update set value = excluded.value;

do $$
declare
  v_pending integer := 0;
begin
  if exists (
    select 1 from public.app_settings
    where key = 'registration_phase7_unsubmitted_numbers_reset_done'
      and value = 'true'
  ) then
    raise notice 'Phase 7 pending-number repair was already applied.';
    return;
  end if;

  update public.profiles p
  set registration_number = null,
      registration_phase_number = 7
  where p.role = 'student'
    and coalesce(p.current_marhalah, 1) = 1
    and p.registration_number ~ '^1\.7\.\d+[A-Z]$'
    and not exists (
      select 1
      from public.exercise_submissions es
      join public.exercises e on e.id = es.exercise_id
      join public.marhalahs m on m.id = e.marhalah_id
      where es.student_id = p.id
        and m.number = 1
        and es.submitted_at is not null
    );

  get diagnostics v_pending = row_count;
  raise notice 'Returned % Marhalah 1 students with 1.7 numbers and no submitted Marhalah 1 assignment to pending.',
    v_pending;

  insert into public.app_settings (key, value)
  values ('registration_phase7_unsubmitted_numbers_reset_done', 'true')
  on conflict (key) do update set value = excluded.value;
end;
$$;
