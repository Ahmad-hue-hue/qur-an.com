-- Repair only registration sequences that were uniquely matched to the
-- 2026-11-29 Marhalah 2/3 reports by saved exercise scores and available
-- result components. The first segment remains the student's current
-- Marhalah; the historical middle and sequence segments are restored.
--
-- This migration is intentionally guarded. If any student's current number
-- differs from the supplied export, or a destination number is already in
-- use by another profile, it stops without updating any rows.
do $$
declare
  v_missing_or_changed integer;
  v_conflicts integer;
begin
  with corrections(student_id, expected_number, restored_number) as (
    values
      ('1b5c86bc-2173-42bd-8d64-9a7c52346d1d'::uuid, '4.4.23B', '4.5.27B'),
      ('9717d943-8095-4e9f-9446-3f0afb786988'::uuid, '4.4.4B', '4.4.57B'),
      ('86ea0021-adeb-41ed-91b9-818454fc82c7'::uuid, '4.4.10A', '4.4.1A'),
      ('d3fcce1b-ef8c-4bf0-a0ad-cc29b036ecc7'::uuid, '4.4.8B', '4.4.2B'),
      ('a7bb05c6-88f9-44ce-921b-f925384872a0'::uuid, '4.4.25B', '4.4.12B'),
      ('cc31b872-0ed0-4d3d-9552-7a57d0f62e78'::uuid, '4.4.21B', '4.4.43B'),
      ('f98112e4-7257-45cd-8c20-b71f3ad3aeab'::uuid, '4.4.5B', '4.4.33B'),
      ('f7339835-0ae7-4626-a513-a849984569be'::uuid, '4.4.4A', '4.4.5A'),
      ('21fd4b1b-5b1d-4782-ae45-41f7f0c81900'::uuid, '4.4.26B', '4.4.31B'),
      ('0cc8dfc9-40ba-4b6e-961f-2ae0d92d9aa4'::uuid, '4.4.28B', '4.4.67B'),
      ('c3835291-0644-4410-a74e-42fb9014b2c1'::uuid, '4.1.6A', '4.1.8A'),
      ('c680bf6b-c32e-4b27-b94a-c32ad86f3821'::uuid, '4.4.10B', '4.4.30B'),
      ('450bb49a-8b16-4668-b868-f30dd1c08cc2'::uuid, '4.4.24B', '4.4.58B'),
      ('fde16926-1cb6-48a6-adb0-e9c0934f1ec6'::uuid, '4.4.16B', '4.4.65B'),
      ('b74c507c-bd56-4989-99f2-21276d7d201b'::uuid, '4.4.19B', '4.4.50B'),
      ('1140c4e0-557a-48b5-a582-d30ee9d70b1c'::uuid, '4.4.6B', '4.4.47B'),
      ('e5b0edf2-1b5e-44de-a564-ca265b862f9d'::uuid, '4.4.1B', '4.4.27B'),
      ('f58e8ce4-8ce0-4141-b7fa-1cb8e1d3a2e3'::uuid, '4.4.7B', '4.4.10B'),
      ('1a221d8e-925e-48a0-b13b-1d732cf9f762'::uuid, '4.4.17B', '4.4.6B'),
      ('3c5bf7c2-9a8b-4187-80ea-8e5020539d24'::uuid, '4.4.7A', '4.4.9A')
  )
  select count(*) into v_missing_or_changed
  from corrections c
  left join public.profiles p on p.id = c.student_id
  where p.id is null
     or p.registration_number is distinct from c.expected_number
        and p.registration_number is distinct from c.restored_number;

  if v_missing_or_changed > 0 then
    raise exception
      'Registration repair stopped: % profile(s) are missing or have unexpected numbers. Re-export current profiles and recheck before retrying.',
      v_missing_or_changed;
  end if;

  with corrections(student_id, restored_number) as (
    values
      ('1b5c86bc-2173-42bd-8d64-9a7c52346d1d'::uuid, '4.5.27B'),
      ('9717d943-8095-4e9f-9446-3f0afb786988'::uuid, '4.4.57B'),
      ('86ea0021-adeb-41ed-91b9-818454fc82c7'::uuid, '4.4.1A'),
      ('d3fcce1b-ef8c-4bf0-a0ad-cc29b036ecc7'::uuid, '4.4.2B'),
      ('a7bb05c6-88f9-44ce-921b-f925384872a0'::uuid, '4.4.12B'),
      ('cc31b872-0ed0-4d3d-9552-7a57d0f62e78'::uuid, '4.4.43B'),
      ('f98112e4-7257-45cd-8c20-b71f3ad3aeab'::uuid, '4.4.33B'),
      ('f7339835-0ae7-4626-a513-a849984569be'::uuid, '4.4.5A'),
      ('21fd4b1b-5b1d-4782-ae45-41f7f0c81900'::uuid, '4.4.31B'),
      ('0cc8dfc9-40ba-4b6e-961f-2ae0d92d9aa4'::uuid, '4.4.67B'),
      ('c3835291-0644-4410-a74e-42fb9014b2c1'::uuid, '4.1.8A'),
      ('c680bf6b-c32e-4b27-b94a-c32ad86f3821'::uuid, '4.4.30B'),
      ('450bb49a-8b16-4668-b868-f30dd1c08cc2'::uuid, '4.4.58B'),
      ('fde16926-1cb6-48a6-adb0-e9c0934f1ec6'::uuid, '4.4.65B'),
      ('b74c507c-bd56-4989-99f2-21276d7d201b'::uuid, '4.4.50B'),
      ('1140c4e0-557a-48b5-a582-d30ee9d70b1c'::uuid, '4.4.47B'),
      ('e5b0edf2-1b5e-44de-a564-ca265b862f9d'::uuid, '4.4.27B'),
      ('f58e8ce4-8ce0-4141-b7fa-1cb8e1d3a2e3'::uuid, '4.4.10B'),
      ('1a221d8e-925e-48a0-b13b-1d732cf9f762'::uuid, '4.4.6B'),
      ('3c5bf7c2-9a8b-4187-80ea-8e5020539d24'::uuid, '4.4.9A')
  )
  select count(*) into v_conflicts
  from corrections c
  join public.profiles p on p.registration_number = c.restored_number
  where p.id <> c.student_id
    and not exists (
      select 1
      from corrections moving
      where moving.student_id = p.id
        and moving.restored_number <> c.restored_number
    );

  if v_conflicts > 0 then
    raise exception
      'Registration repair stopped: % destination number(s) are already assigned to other profiles. Resolve those conflicts before retrying.',
      v_conflicts;
  end if;

  -- Two verified destination numbers are currently held by other students
  -- included in this same repair. Vacate those two slots first; the guarded
  -- update below then assigns both students their confirmed numbers.
  update public.profiles
  set registration_number = null
  where (id = 'c680bf6b-c32e-4b27-b94a-c32ad86f3821'::uuid and registration_number = '4.4.10B')
     or (id = '1140c4e0-557a-48b5-a582-d30ee9d70b1c'::uuid and registration_number = '4.4.6B');

  with corrections(student_id, restored_number) as (
    values
      ('1b5c86bc-2173-42bd-8d64-9a7c52346d1d'::uuid, '4.5.27B'),
      ('9717d943-8095-4e9f-9446-3f0afb786988'::uuid, '4.4.57B'),
      ('86ea0021-adeb-41ed-91b9-818454fc82c7'::uuid, '4.4.1A'),
      ('d3fcce1b-ef8c-4bf0-a0ad-cc29b036ecc7'::uuid, '4.4.2B'),
      ('a7bb05c6-88f9-44ce-921b-f925384872a0'::uuid, '4.4.12B'),
      ('cc31b872-0ed0-4d3d-9552-7a57d0f62e78'::uuid, '4.4.43B'),
      ('f98112e4-7257-45cd-8c20-b71f3ad3aeab'::uuid, '4.4.33B'),
      ('f7339835-0ae7-4626-a513-a849984569be'::uuid, '4.4.5A'),
      ('21fd4b1b-5b1d-4782-ae45-41f7f0c81900'::uuid, '4.4.31B'),
      ('0cc8dfc9-40ba-4b6e-961f-2ae0d92d9aa4'::uuid, '4.4.67B'),
      ('c3835291-0644-4410-a74e-42fb9014b2c1'::uuid, '4.1.8A'),
      ('c680bf6b-c32e-4b27-b94a-c32ad86f3821'::uuid, '4.4.30B'),
      ('450bb49a-8b16-4668-b868-f30dd1c08cc2'::uuid, '4.4.58B'),
      ('fde16926-1cb6-48a6-adb0-e9c0934f1ec6'::uuid, '4.4.65B'),
      ('b74c507c-bd56-4989-99f2-21276d7d201b'::uuid, '4.4.50B'),
      ('1140c4e0-557a-48b5-a582-d30ee9d70b1c'::uuid, '4.4.47B'),
      ('e5b0edf2-1b5e-44de-a564-ca265b862f9d'::uuid, '4.4.27B'),
      ('f58e8ce4-8ce0-4141-b7fa-1cb8e1d3a2e3'::uuid, '4.4.10B'),
      ('1a221d8e-925e-48a0-b13b-1d732cf9f762'::uuid, '4.4.6B'),
      ('3c5bf7c2-9a8b-4187-80ea-8e5020539d24'::uuid, '4.4.9A')
  )
  update public.profiles p
  set registration_number = c.restored_number
  from corrections c
  where p.id = c.student_id
    and p.registration_number is distinct from c.restored_number;
end;
$$;
