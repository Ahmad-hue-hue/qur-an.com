-- Admin-configurable middle segment of newly assigned registration numbers.
create table if not exists public.app_settings (
  key text primary key,
  value text not null
);

insert into public.app_settings (key, value)
values ('registration_phase_number', '6')
on conflict (key) do nothing;

alter table public.app_settings enable row level security;

drop policy if exists "app_settings_admin_read" on public.app_settings;
create policy "app_settings_admin_read"
on public.app_settings for select
to authenticated
using (public.is_admin());

create or replace function public.get_registration_phase_number()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select value::integer from public.app_settings where key = 'registration_phase_number'),
    6
  );
$$;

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
  student_gender text;
  prefix text;
  seq_num int;
  suffix text;
begin
  select registration_number, coalesce(current_marhalah, 1), gender
  into reg_no, marhalah_num, student_gender
  from public.profiles
  where id = p_student_id;

  if not found then
    raise exception 'Student profile not found';
  end if;
  if reg_no is not null then
    return reg_no;
  end if;

  phase_num := public.get_registration_phase_number();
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

revoke all on function public.get_registration_phase_number() from public, anon;
revoke all on function public.set_registration_phase_number(integer) from public, anon;
revoke all on function public.assign_registration_number(uuid) from public, anon, authenticated;
grant execute on function public.get_registration_phase_number() to authenticated, service_role;
grant execute on function public.set_registration_phase_number(integer) to authenticated, service_role;
grant execute on function public.assign_registration_number(uuid) to service_role;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  registration_number text;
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

  if coalesce(new.raw_user_meta_data ->> 'role', 'student') = 'student' then
    registration_number := public.assign_registration_number(new.id);
  end if;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
