-- 073: Resend of an account invitation is refused within 60 seconds of the
-- account's last invitation (#230, change limit-invitation-resends). The
-- refusal is VT007 VALIDATION with the detail RESEND_TOO_SOON, which the
-- accounts Edge Function already passes on as its reason: no RPC's arguments
-- or answers change, and the function needs no redeploy.
--
-- Only vitally_private.account_check (047) is replaced; its new lines are
-- marked -- 073. Both vitally_prepare_account and vitally_record_account run it
-- under the workspace lock, and record sets invited_at under that same lock, so
-- of two resends at the same moment the second reads the first's invitation
-- and is refused.
--
-- The comparison is invited_at > now() - 60 seconds, so it also refuses a
-- negative age: now() is when the transaction started, and a resend that
-- started before the last invitation and then waited for the lock reads an
-- invited_at later than its own now(). An account with no invited_at is not
-- refused.
--
-- The database is never told whether the email was sent, so a failed send
-- keeps the gap: Resend is open again 60 seconds after the failed attempt.

create or replace function vitally_private.account_check(p_workspace_id uuid,p_op text,p_target jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_key text;
 v_volunteer uuid;
 v_email text;
 v_person public.people;
 v_account public.accounts;
 v_reusable uuid;
begin
 if p_workspace_id is null or p_op is null or p_op not in ('create','invite','resend')
  or p_target is null or jsonb_typeof(p_target)<>'object' then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 -- Only now is p_target known to be an object that has keys to count.
 if (select count(*) from jsonb_object_keys(p_target))<>1 then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 select k into v_key from jsonb_object_keys(p_target) k;
 if v_key not in ('volunteerId','email') or jsonb_typeof(p_target->v_key)<>'string'
  or (p_op='create' and v_key<>'volunteerId') or (p_op='invite' and v_key<>'email') then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;

 if v_key='volunteerId' then
  if (p_target->>'volunteerId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
   raise sqlstate 'VT007' using message='VALIDATION';
  end if;
  v_volunteer=(p_target->>'volunteerId')::uuid;
  -- A person of this workspace on its current-season roster.
  select p.* into v_person from public.people p
   join public.workspaces w on w.id=p.workspace_id
   join public.roster_entries r on r.workspace_id=p.workspace_id and r.person_id=p.id and r.season=w.current_season
   where p.workspace_id=p_workspace_id and p.id=v_volunteer;
  if not found then
   raise sqlstate 'VT002' using message='NOT_FOUND';
  end if;
  select * into v_account from public.accounts a where a.workspace_id=p_workspace_id and a.person_id=v_volunteer;
 else
  v_email=lower(btrim(p_target->>'email'));
  if length(v_email)>254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)+$' then
   raise sqlstate 'VT007' using message='VALIDATION';
  end if;
 end if;

 if p_op='resend' then
  if v_key='email' then
   select a.* into v_account from public.accounts a join auth.users u on u.id=a.user_id
    where a.workspace_id=p_workspace_id and lower(u.email)=v_email
    order by a.invited_at desc nulls last limit 1;
   if not found then
    raise sqlstate 'VT002' using message='NOT_FOUND';
   end if;
  end if;
  if v_account.status is distinct from 'invited' then
   raise sqlstate 'VT004' using message='INVALID_TRANSITION';
  end if;
  if v_account.invited_at>now()-interval '60 seconds' then -- 073
   raise sqlstate 'VT007' using message='VALIDATION',detail='RESEND_TOO_SOON'; -- 073
  end if; -- 073
  select lower(u.email) into v_email from auth.users u where u.id=v_account.user_id;
  return jsonb_build_object('op',p_op,'email',v_email,'reusableUserId',null,
   'volunteerId',v_account.person_id,'accountRevision',v_account.revision);
 end if;

 if p_op='create' then
  -- NO_EMAIL, then the volunteer's own account: ALREADY_INVITED while it is
  -- invited or active (or the person is linked to a sign-in at all), and
  -- USE_REACTIVATE once it is deactivated.
  select lower(btrim(v.email)) into v_email from public.volunteer_profiles v
   where v.workspace_id=p_workspace_id and v.person_id=v_volunteer;
  if v_email is null or v_email='' then
   raise sqlstate 'VT007' using message='VALIDATION',detail='NO_EMAIL';
  end if;
  if v_account.status in ('invited','active') then
   raise sqlstate 'VT007' using message='VALIDATION',detail='ALREADY_INVITED';
  end if;
  if v_account.status='deactivated' then
   raise sqlstate 'VT007' using message='VALIDATION',detail='USE_REACTIVATE';
  end if;
  if v_person.user_id is not null then
   raise sqlstate 'VT007' using message='VALIDATION',detail='ALREADY_INVITED';
  end if;
 else
  -- invite: an email whose user has a client account, in any workspace.
  if exists(select 1 from auth.users u
   join public.accounts a on a.user_id=u.id
   join public.memberships m on m.workspace_id=a.workspace_id and m.user_id=a.user_id and m.access='applicant'
   where lower(u.email)=v_email) then
   raise sqlstate 'VT007' using message='VALIDATION',detail='ALREADY_INVITED';
  end if;
 end if;
 -- The email belongs to a user with any account row, staff or client, in any
 -- status and any workspace. The target has none at this point.
 if exists(select 1 from auth.users u join public.accounts a on a.user_id=u.id where lower(u.email)=v_email) then
  raise sqlstate 'VT007' using message='VALIDATION',detail='EMAIL_IN_USE';
 end if;
 if p_op='invite' and exists(select 1 from public.volunteer_profiles v where v.email=v_email) then
  raise sqlstate 'VT007' using message='VALIDATION',detail='EMAIL_ON_ROSTER';
 end if;
 -- An auth user with this email and no account row at all is reused.
 select u.id into v_reusable from auth.users u
  where lower(u.email)=v_email and not exists(select 1 from public.accounts a where a.user_id=u.id)
  order by u.created_at,u.id limit 1;
 return jsonb_build_object('op',p_op,'email',v_email,'reusableUserId',v_reusable,
  'volunteerId',v_volunteer,'accountRevision',null);
end;
$$;
revoke all on function vitally_private.account_check(uuid,text,jsonb) from public,anon,authenticated,service_role;
