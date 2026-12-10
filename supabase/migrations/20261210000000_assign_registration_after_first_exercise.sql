-- Keep student registration numbers unassigned at account creation.
-- The existing submit_exercise RPC assigns the number on the student's
-- first submitted exercise using the configured registration phase number.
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
