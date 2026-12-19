-- Restore existing students' registration phase segment after the old
-- phase-change function reassigned all students to the newly selected phase.
-- Phase changes going forward only update the setting for future registrations.

alter table public.profiles
  add column if not exists registration_phase_number integer
  not null default public.get_registration_phase_number();

alter table public.marhalah_attempt_history
  add column if not exists is_phase_archive boolean not null default false;

create or replace function public.set_registration_phase_number(p_phase_number integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin only';
  end if;
  if p_phase_number is null or p_phase_number < 0 or p_phase_number > 2147483647 then
    raise exception 'Registration phase number must be a non-negative whole number';
  end if;

  insert into public.app_settings (key, value)
  values ('registration_phase_number', p_phase_number::text)
  on conflict (key) do update set value = excluded.value;

  return p_phase_number;
end;
$$;

revoke all on function public.set_registration_phase_number(integer) from public, anon;
grant execute on function public.set_registration_phase_number(integer) to authenticated, service_role;

create or replace function public.assign_registration_number(p_student_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  reg_no text;
  marhalah_num int;
  phase_num int;
  registered_phase_num int;
  student_gender text;
  prefix text;
  seq_num int;
  suffix text;
begin
  select registration_number, coalesce(current_marhalah, 1), gender, registration_phase_number
  into reg_no, marhalah_num, student_gender, registered_phase_num
  from public.profiles
  where id = p_student_id;

  if not found then
    raise exception 'Student profile not found';
  end if;
  if reg_no is not null then
    return reg_no;
  end if;

  phase_num := coalesce(registered_phase_num, public.get_registration_phase_number());
  prefix := marhalah_num::text || '.' || phase_num::text || '.';
  suffix := case when student_gender = 'female' then 'B' else 'A' end;

  select coalesce(
    max((regexp_match(registration_number, '\.(\d+)[A-Z]$'))[1]::int),
    0
  ) + 1
  into seq_num
  from public.profiles
  where registration_number like prefix || '%';

  reg_no := prefix || seq_num::text || suffix;
  update public.profiles set registration_number = reg_no where id = p_student_id;
  return reg_no;
end;
$$;

revoke all on function public.assign_registration_number(uuid) from public, anon, authenticated;
grant execute on function public.assign_registration_number(uuid) to service_role;

do $$
declare
  v_overwritten_phase integer;
  v_restore_phase integer;
begin
  if exists (
    select 1 from public.app_settings
    where key = 'registration_phase_restore_done'
      and value = 'true'
  ) then
    raise notice 'Registration phase restoration was already applied.';
    return;
  end if;

  select mode() within group (
    order by substring(registration_number from '^\d+\.(\d+)\.')::integer
  )
  into v_overwritten_phase
  from public.profiles
  where role = 'student'
    and registration_number ~ '^\d+\.\d+\.\d+[A-Z]$';

  select max(registration_phase_number)
  into v_restore_phase
  from public.marhalah_attempt_history
  where registration_phase_number is not null
    and registration_phase_number <> coalesce(
      v_overwritten_phase,
      public.get_registration_phase_number()
    );

  -- Phase 6 was the project's initial registration phase. Use it for
  -- students whose original phase cannot be inferred from saved history.
  v_restore_phase := coalesce(v_restore_phase, 6);

  -- Existing history contains the only recoverable per-student phase for
  -- students whose registration number was overwritten by the earlier reset.
  with previous_phase as (
    select distinct on (student_id)
      h.student_id, h.registration_phase_number
    from public.marhalah_attempt_history h
    join public.profiles p on p.id = h.student_id
    where h.registration_phase_number is not null
      and h.registration_phase_number <> coalesce(
        substring(p.registration_number from '^\d+\.(\d+)\.')::integer,
        v_overwritten_phase,
        public.get_registration_phase_number()
      )
    order by h.student_id, h.concluded_at desc
  ), restored as (
    select p.id, p.registration_number,
      coalesce(h.registration_phase_number, v_restore_phase) as phase_number
    from public.profiles p
    left join previous_phase h on h.student_id = p.id
    where p.role = 'student'
      and p.registration_number ~ '^\d+\.\d+\.\d+[A-Z]$'
  )
  update public.profiles p
  set registration_phase_number = r.phase_number,
      registration_number = case
        when r.registration_number ~ '^\d+\.\d+\.\d+[A-Z]$'
          then split_part(r.registration_number, '.', 1)
            || '.' || r.phase_number::text || '.'
            || split_part(r.registration_number, '.', 3)
        else r.registration_number
      end
  from restored r
  where p.id = r.id;

  -- Keep existing attempt summaries visible in the archived-results section,
  -- including records created before this marker was introduced.
  update public.marhalah_attempt_history
  set is_phase_archive = true
  where is_phase_archive = false;

  insert into public.app_settings (key, value)
  values ('registration_phase_number', v_restore_phase::text)
  on conflict (key) do update set value = excluded.value;

  insert into public.app_settings (key, value)
  values ('registration_phase_restore_done', 'true')
  on conflict (key) do update set value = excluded.value;
end;
$$;
