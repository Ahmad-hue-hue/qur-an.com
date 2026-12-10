-- Keep the first registration-number segment aligned with the student's
-- current Maráḥalah, including both automatic and staff-initiated promotions.
create or replace function public.sync_registration_number_marhalah()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_registration_number text;
  v_parts text[];
  v_phase text;
  v_sequence integer;
  v_suffix text;
  v_prefix text;
  v_new_registration_number text;
begin
  if new.current_marhalah is not distinct from old.current_marhalah then
    return new;
  end if;

  v_registration_number := coalesce(new.registration_number, old.registration_number);
  v_parts := regexp_match(v_registration_number, '^\d+\.(\d+)\.(\d+)([A-Z])$');
  if v_parts is null then
    return new;
  end if;

  v_phase := v_parts[1];
  v_sequence := v_parts[2]::integer;
  v_suffix := v_parts[3];
  v_prefix := new.current_marhalah::text || '.' || v_phase || '.';
  v_new_registration_number := v_prefix || v_sequence::text || v_suffix;

  if v_new_registration_number <> v_registration_number then
    -- Serialize checks for the same stage and phase so parallel promotions
    -- cannot be assigned the same fallback sequence.
    perform pg_advisory_xact_lock(hashtext(v_prefix));

    if exists (
      select 1
      from public.profiles p
      where p.registration_number = v_new_registration_number
        and p.id <> new.id
    ) then
      select coalesce(
        max((regexp_match(p.registration_number, '^\d+\.' || v_phase || '\.(\d+)[A-Z]$'))[1]::integer),
        0
      ) + 1
      into v_sequence
      from public.profiles p
      where p.registration_number like v_prefix || '%';

      v_new_registration_number := v_prefix || v_sequence::text || v_suffix;
    end if;

    new.registration_number := v_new_registration_number;
  end if;

  return new;
end;
$$;

revoke all on function public.sync_registration_number_marhalah() from public, anon, authenticated;

drop trigger if exists sync_registration_number_marhalah on public.profiles;
create trigger sync_registration_number_marhalah
before update of current_marhalah on public.profiles
for each row
execute function public.sync_registration_number_marhalah();
