-- Separate admin-only promotion override. Automatic promotion functions and
-- triggers are intentionally unchanged.
create or replace function public.admin_manually_promote_student(
  p_student_id uuid,
  p_expected_current_marhalah smallint
)
returns smallint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current_marhalah smallint;
  v_next_marhalah_id bigint;
begin
  if not public.is_admin() then
    raise exception 'Admin only';
  end if;

  select current_marhalah
  into v_current_marhalah
  from public.profiles
  where id = p_student_id
    and role = 'student'
  for update;

  if not found then
    raise exception 'Student not found';
  end if;

  if v_current_marhalah is distinct from p_expected_current_marhalah then
    raise exception 'Student Marhalah changed. Refresh and try again.';
  end if;

  if v_current_marhalah >= 4 then
    raise exception 'Student is already in the final Marhalah';
  end if;

  select id
  into v_next_marhalah_id
  from public.marhalahs
  where number = v_current_marhalah + 1;

  if not found then
    raise exception 'Next Marhalah not found';
  end if;

  -- Match the normal promotion cleanup: preserve the target stage's old work
  -- in archived rows, then begin the target stage with clean current results.
  perform public.reset_marhalah_progress(p_student_id, v_next_marhalah_id);

  update public.profiles
  set current_marhalah = v_current_marhalah + 1
  where id = p_student_id
    and current_marhalah = v_current_marhalah;

  return v_current_marhalah + 1;
end;
$$;

revoke all on function public.admin_manually_promote_student(uuid, smallint)
  from public, anon;
grant execute on function public.admin_manually_promote_student(uuid, smallint)
  to authenticated, service_role;
