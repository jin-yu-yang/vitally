-- 065: Take the workspace lock before the caller's membership, in every RPC that
-- takes the workspace lock (OpenSpec change lock-workspace-before-membership,
-- design D1-D7; #274, #305).
--
-- Until now vitally_private.require_membership() (003) locked the caller's
-- membership FOR SHARE, and only then did an RPC take the workspace advisory
-- lock. Admin actions take the workspace lock first and then the target's
-- membership (Deactivate, Start next season, Remove from roster), so a call
-- that held its own membership FOR SHARE while waiting for the workspace lock
-- could deadlock with an admin action on that very person (40P01), and a
-- staff check made before the lock could be stale by the time the lock came.
--
-- In order:
--   §1 vitally_private.require_membership_under_workspace_lock(): the same
--      answer as require_membership(), taking the workspace lock first and the
--      caller's membership FOR SHARE second (design D1, D2);
--   §2 the 22 public RPCs that take the workspace lock, re-created to call it.
--      Each is its latest definition, with the one call changed and marked
--      -- 065, as 061 and 063 mark their lines, so a reviewer can diff each
--      against its source (design D7). The same signatures, grants and answers.
--      Grouped by the migration that holds the latest definition:
--      - 047: vitally_prepare_account, vitally_reactivate_account,
--        vitally_client_invitations, vitally_cancel_invitation,
--        vitally_expire_invitations, vitally_activate_client_account,
--        vitally_complete_site_check;
--      - 052: vitally_record_account, vitally_set_site_coordinator,
--        vitally_deactivate_account, vitally_save_season_settings,
--        vitally_set_site_number;
--      - 055: vitally_start_next_season;
--      - 058: vitally_save_schedule_settings, vitally_save_shift,
--        vitally_remove_shift;
--      - 060: vitally_check_in, vitally_check_out, vitally_save_check_in,
--        vitally_remove_check_in;
--      - 061: vitally_save_volunteer;
--      - 063: vitally_remove_from_roster.
--
-- The lock order is now: the workspace advisory lock, then the caller's
-- membership FOR SHARE, then whatever each RPC locks after (for Remove from
-- roster: the person's membership, the profile, the entry, the shifts, the
-- check-in, then the account). Every check in those RPCs, can_check_in
-- included, now runs under the lock, so a call queued behind an admin action
-- sees its result: a caller deactivated meanwhile answers FORBIDDEN with no
-- receipt.
--
-- The writes that take no workspace lock (vitally_save_my_profile,
-- vitally_mark_upload_sent, the case actions and claims) keep
-- require_membership(): they cannot wait for the workspace lock while holding
-- their membership, so they cannot form this cycle.
--
-- Comments in earlier migrations that no longer hold. Those files are not
-- edited; this is the correction, and the function bodies below carry the
-- corrected wording:
--   - 055 says a staff write takes FOR SHARE on its own membership first, and
--     that another site coordinator holds FOR SHARE on their membership while
--     waiting for the workspace lock. Now a call that takes the workspace lock
--     waits for it before it takes its membership, so neither holds. Only the
--     case writes, which take no workspace lock, hold their membership first.
--   - 059 says "Admins' writes take the workspace lock first ... The person's
--     own writes don't take it", and has a "Known limit". Now every write that
--     takes the workspace lock takes it first, the person's own included, so
--     the limit is gone.
--   - 063 has "Two 060 lock shapes this change leaves as they are". Both are
--     fixed here: a volunteer's own check-in or check-out no longer holds its
--     membership while waiting for the workspace lock, and a site
--     coordinator's check-in now tests can_check_in under the lock, so it
--     cannot land after their removal and stay open.

-- ---------------------------------------------------------------------------
-- §1. The helper. require_membership() with the workspace lock first. The
-- first read takes no lock: it only finds which workspace's lock to take, and
-- the membership is read again FOR SHARE after the lock, so a membership
-- deactivated while this call waited is not returned (FORBIDDEN, as when it was
-- never active). Re-entrant with the RPC's own later lock.

create function vitally_private.require_membership_under_workspace_lock() returns public.memberships
language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_user uuid=auth.uid();
 v_workspace uuid;
begin
 if v_user is null then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 select workspace_id into v_workspace from public.memberships where user_id=v_user and active;
 if not found then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_workspace::text,0));
 select * into v_member from public.memberships where user_id=v_user and active and workspace_id=v_workspace for share;
 if not found then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 return v_member;
end;
$$;
revoke all on function vitally_private.require_membership_under_workspace_lock() from public,anon,authenticated,service_role;

-- ---------------------------------------------------------------------------
-- §2. The 22 RPCs, each re-created from its latest definition. Only the
-- membership helper call changes, and the in-body comments that the header
-- names, which are marked -- 065.

-- From 047 (vitally_prepare_account); only the membership helper changes (065)
create or replace function public.vitally_prepare_account(p_action_id uuid,p_op text,p_target jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_stored jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 -- The lock first, so a retry that arrives while its first request is still
 -- recording waits for that record and then finds its receipt.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 if p_action_id is not null then
  select r.receipt into v_stored from public.action_receipts r
   where r.workspace_id=v_member.workspace_id and r.actor_user_id=v_member.user_id and r.action_id=p_action_id
    and r.operation='RECORD_ACCOUNT' and r.receipt is not null;
  if v_stored is not null then
   return jsonb_build_object('replay',v_stored);
  end if;
 end if;
 -- An expired invitation is cancelled before it is judged.
 perform vitally_private.expire_invitations(v_member.workspace_id);
 return vitally_private.account_check(v_member.workspace_id,p_op,p_target);
end;
$$;
revoke all on function public.vitally_prepare_account(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vitally_prepare_account(uuid,text,jsonb) to authenticated;

-- From 047 (vitally_reactivate_account); only the membership helper changes (065)
create or replace function public.vitally_reactivate_account(p_action_id uuid,p_volunteer_id uuid,p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_account public.accounts;
 v_digest text;
 v_status text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_volunteer_id is null or p_expected_revision is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','REACTIVATE_ACCOUNT','volunteerId',p_volunteer_id,
  'expectedRevision',p_expected_revision,'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'REACTIVATE_ACCOUNT',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 perform vitally_private.expire_invitations(v_member.workspace_id);
 if not exists(select 1 from public.people p where p.workspace_id=v_member.workspace_id and p.id=p_volunteer_id) then
  raise sqlstate 'VT002' using message='NOT_FOUND';
 end if;
 select * into v_account from public.accounts
  where workspace_id=v_member.workspace_id and person_id=p_volunteer_id for update;
 if not found then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
 if v_account.revision<>p_expected_revision then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 v_status=vitally_private.reactivate_account(v_member.workspace_id,v_account.user_id);
 v_result=jsonb_build_object('actionId',p_action_id,'status',v_status,'accountRevision',v_account.revision+1);
 update public.action_receipts set target_id=p_volunteer_id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_reactivate_account(uuid,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.vitally_reactivate_account(uuid,uuid,bigint) to authenticated;

-- From 047 (vitally_client_invitations); only the membership helper changes (065)
create or replace function public.vitally_client_invitations()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 perform vitally_private.expire_invitations(v_member.workspace_id);
 return coalesce((
  select jsonb_agg(jsonb_build_object('email',lower(u.email),'status',a.status,'invitedAt',a.invited_at,
    'activatedAt',a.activated_at,'expiresAt',a.expires_at,'accountRevision',a.revision)
   order by coalesce(a.invited_at,a.activated_at) desc nulls last,lower(u.email) collate "C")
  from public.accounts a
  join public.memberships m on m.workspace_id=a.workspace_id and m.user_id=a.user_id and m.access='applicant'
  join auth.users u on u.id=a.user_id
  where a.workspace_id=v_member.workspace_id and a.status<>'deactivated'),'[]'::jsonb);
end;
$$;
revoke all on function public.vitally_client_invitations() from public,anon,authenticated,service_role;
grant execute on function public.vitally_client_invitations() to authenticated;

-- From 047 (vitally_cancel_invitation); only the membership helper changes (065)
create or replace function public.vitally_cancel_invitation(p_action_id uuid,p_target jsonb,p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_account public.accounts;
 v_digest text;
 v_key text;
 v_volunteer uuid;
 v_email text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_expected_revision is null or p_target is null or jsonb_typeof(p_target)<>'object' then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 if (select count(*) from jsonb_object_keys(p_target))<>1 then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 select k into v_key from jsonb_object_keys(p_target) k;
 if v_key not in ('volunteerId','email') or jsonb_typeof(p_target->v_key)<>'string'
  or (v_key='volunteerId' and (p_target->>'volunteerId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','CANCEL_INVITATION','target',p_target,
  'expectedRevision',p_expected_revision,'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'CANCEL_INVITATION',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 perform vitally_private.expire_invitations(v_member.workspace_id);
 if v_key='volunteerId' then
  v_volunteer=(p_target->>'volunteerId')::uuid;
  if not exists(select 1 from public.people p where p.workspace_id=v_member.workspace_id and p.id=v_volunteer) then
   raise sqlstate 'VT002' using message='NOT_FOUND';
  end if;
  select * into v_account from public.accounts
   where workspace_id=v_member.workspace_id and person_id=v_volunteer for update;
  if not found then
   raise sqlstate 'VT004' using message='INVALID_TRANSITION';
  end if;
 else
  v_email=lower(btrim(p_target->>'email'));
  select a.* into v_account from public.accounts a
   join public.memberships m on m.workspace_id=a.workspace_id and m.user_id=a.user_id and m.access='applicant'
   join auth.users u on u.id=a.user_id
   where a.workspace_id=v_member.workspace_id and lower(u.email)=v_email
   order by a.invited_at desc nulls last limit 1 for update of a;
  if not found then
   raise sqlstate 'VT002' using message='NOT_FOUND';
  end if;
 end if;
 if v_account.revision<>p_expected_revision then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 perform vitally_private.cancel_invitation(v_member.workspace_id,v_account.user_id);
 v_result=jsonb_build_object('actionId',p_action_id,'status','none');
 update public.action_receipts set target_id=coalesce(v_volunteer,v_account.user_id),receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_cancel_invitation(uuid,jsonb,bigint) from public,anon,authenticated,service_role;
grant execute on function public.vitally_cancel_invitation(uuid,jsonb,bigint) to authenticated;

-- From 047 (vitally_expire_invitations); only the membership helper changes (065)
create or replace function public.vitally_expire_invitations()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 return vitally_private.expire_invitations(v_member.workspace_id);
end;
$$;
revoke all on function public.vitally_expire_invitations() from public,anon,authenticated,service_role;
grant execute on function public.vitally_expire_invitations() to authenticated;

-- From 047 (vitally_activate_client_account); only the membership helper changes (065)
-- The source says a non-invited account answers without the lock; it now waits for the lock first.
create or replace function public.vitally_activate_client_account()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_account public.accounts;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 if v_member.access<>'applicant' then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 select * into v_account from public.accounts
  where workspace_id=v_member.workspace_id and user_id=v_member.user_id;
 if not found or v_account.status<>'invited' then
  return jsonb_build_object('status',coalesce(v_account.status,'active'));
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 select * into v_account from public.accounts
  where workspace_id=v_member.workspace_id and user_id=v_member.user_id for update;
 if not found then
  return jsonb_build_object('status','cancelled');
 end if;
 if v_account.status='invited' and v_account.activated_at is null and v_account.expires_at<now()
  and not vitally_private.membership_in_use(v_member.workspace_id,v_member.user_id) then
  perform vitally_private.cancel_invitation(v_member.workspace_id,v_member.user_id);
  return jsonb_build_object('status','cancelled');
 end if;
 perform vitally_private.activate_client_account(v_member.workspace_id,v_member.user_id);
 return jsonb_build_object('status',case when v_account.status='invited' then 'active' else v_account.status end);
end;
$$;
revoke all on function public.vitally_activate_client_account() from public,anon,authenticated,service_role;
grant execute on function public.vitally_activate_client_account() to authenticated;

-- From 047 (vitally_complete_site_check); only the membership helper changes (065)
create or replace function public.vitally_complete_site_check(p_name text,p_sidn text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_account public.accounts;
 v_name text=btrim(coalesce(p_name,''));
 v_site text;
 v_attempts integer;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 if v_member.access<>'staff' then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 select * into v_account from public.accounts
  where workspace_id=v_member.workspace_id and user_id=v_member.user_id for update;
 if not found or v_account.person_id is null then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if v_account.status<>'invited' or v_account.activated_at is not null then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
 if v_account.expires_at<now() then
  perform vitally_private.cancel_invitation(v_member.workspace_id,v_member.user_id);
  return jsonb_build_object('status','cancelled','reason','EXPIRED');
 end if;
 if v_name='' or length(v_name)>80 then
  raise sqlstate 'VT007' using message='VALIDATION',detail='NO_NAME';
 end if;
 if vitally_private.normalize_sidn(p_sidn)='' then
  raise sqlstate 'VT007' using message='VALIDATION',detail='NO_SIDN';
 end if;
 select n.sidn into v_site from vitally_private.site_numbers n where n.workspace_id=v_member.workspace_id;
 if v_site is null then
  raise sqlstate 'VT007' using message='VALIDATION',detail='SITE_NOT_SET';
 end if;
 if vitally_private.normalize_sidn(p_sidn)=v_site then
  update public.volunteer_profiles set signed_in_name=v_name,revision=revision+1,updated_at=now()
   where workspace_id=v_member.workspace_id and person_id=v_account.person_id;
  update public.accounts set status='active',activated_at=now(),expires_at=null,site_check_attempts=0,
    revision=revision+1,updated_at=now()
   where workspace_id=v_member.workspace_id and user_id=v_member.user_id;
  return jsonb_build_object('status','active');
 end if;
 v_attempts=v_account.site_check_attempts+1;
 if v_attempts>=5 then
  perform vitally_private.cancel_invitation(v_member.workspace_id,v_member.user_id);
  return jsonb_build_object('status','cancelled','reason','TOO_MANY_ATTEMPTS');
 end if;
 update public.accounts set site_check_attempts=v_attempts,revision=revision+1,updated_at=now()
  where workspace_id=v_member.workspace_id and user_id=v_member.user_id;
 return jsonb_build_object('status','invited','reason','WRONG_SITE','attemptsLeft',5-v_attempts);
end;
$$;
revoke all on function public.vitally_complete_site_check(text,text) from public,anon,authenticated,service_role;
grant execute on function public.vitally_complete_site_check(text,text) to authenticated;

-- From 052 (vitally_record_account); only the membership helper changes (065)
create or replace function public.vitally_record_account(p_action_id uuid,p_op text,p_target jsonb,p_user_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_digest text;
 v_check jsonb;
 v_email text;
 v_volunteer uuid;
 v_user_email text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_op='resend' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
  perform vitally_private.expire_invitations(v_member.workspace_id);
  v_check=vitally_private.account_check(v_member.workspace_id,'resend',p_target);
  update public.accounts a set invited_at=now(),expires_at=now()+interval '7 days',revision=revision+1,updated_at=now()
   from auth.users u
   where a.workspace_id=v_member.workspace_id and a.status='invited' and u.id=a.user_id
    and a.revision=(v_check->>'accountRevision')::bigint and lower(u.email)=v_check->>'email'
   returning to_jsonb(a.revision) into v_result;
  return jsonb_build_object('status','invited','email',v_check->>'email','accountRevision',v_result);
 end if;
 if p_action_id is null or p_user_id is null or p_op is null or p_op not in ('create','invite') then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 perform vitally_private.expire_invitations(v_member.workspace_id);
 v_digest=encode(extensions.digest(jsonb_build_object('operation','RECORD_ACCOUNT','op',p_op,'target',p_target,
  'userId',p_user_id,'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'RECORD_ACCOUNT',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 v_check=vitally_private.account_check(v_member.workspace_id,p_op,p_target);
 v_email=v_check->>'email';
 v_volunteer=(v_check->>'volunteerId')::uuid;
 select lower(u.email) into v_user_email from auth.users u where u.id=p_user_id;
 if v_user_email is null or v_user_email<>v_email then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 if exists(select 1 from public.accounts a where a.user_id=p_user_id) then
  raise sqlstate 'VT007' using message='VALIDATION',detail='EMAIL_IN_USE';
 end if;
 begin
  if p_op='create' then
   insert into public.memberships(workspace_id,user_id,access) values(v_member.workspace_id,p_user_id,'staff');
   update public.people set user_id=p_user_id -- 052
    where workspace_id=v_member.workspace_id and id=v_volunteer;
   update public.volunteer_profiles set revision=revision+1,updated_at=now()
    where workspace_id=v_member.workspace_id and person_id=v_volunteer;
  else
   insert into public.memberships(workspace_id,user_id,access) values(v_member.workspace_id,p_user_id,'applicant');
  end if;
  insert into public.accounts(workspace_id,user_id,person_id,status,invited_at,invited_by,expires_at)
   values(v_member.workspace_id,p_user_id,v_volunteer,'invited',now(),v_person.id,now()+interval '7 days');
 exception when unique_violation then
  -- Another active membership for this user (memberships_one_active_workspace)
  -- or a row that appeared meanwhile.
  -- An accounts (workspace_id,person_id) clash is unreachable: the advisory lock serializes the re-check.
  raise sqlstate 'VT007' using message='VALIDATION',detail='EMAIL_IN_USE';
 end;
 v_result=jsonb_build_object('actionId',p_action_id,'status','invited','email',v_email,'accountRevision',1);
 update public.action_receipts set target_id=coalesce(v_volunteer,p_user_id),receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_record_account(uuid,text,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.vitally_record_account(uuid,text,jsonb,uuid) to authenticated;

-- From 052 (vitally_set_site_coordinator); only the membership helper changes (065)
-- The source's check order puts the workspace lock after a check or a lookup; the lock is now taken first, before any check.
create or replace function public.vitally_set_site_coordinator(p_action_id uuid,p_volunteer_id uuid,p_expected_revision bigint,p_granted boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_account public.accounts;
 v_digest text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null
  or not vitally_private.is_site_coordinator(v_member.workspace_id,v_person.id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_volunteer_id is null or p_expected_revision is null or p_granted is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','SET_SITE_COORDINATOR','volunteerId',p_volunteer_id,
  'expectedRevision',p_expected_revision,'granted',p_granted,'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'SET_SITE_COORDINATOR',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 if not exists(select 1 from public.people p where p.workspace_id=v_member.workspace_id and p.id=p_volunteer_id) then
  raise sqlstate 'VT002' using message='NOT_FOUND';
 end if;
 select a.* into v_account from public.accounts a
  join public.memberships m on m.workspace_id=a.workspace_id and m.user_id=a.user_id
  where a.workspace_id=v_member.workspace_id and a.person_id=p_volunteer_id
   and a.status='active' and m.active and m.access='staff'
  for update of a;
 if not found then
  raise sqlstate 'VT007' using message='VALIDATION',detail='NO_ACTIVE_ACCOUNT';
 end if;
 if v_account.revision<>p_expected_revision then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 if v_account.is_site_coordinator=p_granted then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
 if not p_granted then
  if exists(select 1 from public.workspaces w
   where w.id=v_member.workspace_id and w.default_followup_person_id=p_volunteer_id) then
   raise sqlstate 'VT004' using message='DEFAULT_FOLLOWUP';
  end if;
  if not exists(select 1 from public.accounts a
   where a.workspace_id=v_member.workspace_id and a.user_id<>v_account.user_id
    and a.status='active' and a.is_site_coordinator) then
   raise sqlstate 'VT004' using message='LAST_SITE_COORDINATOR';
  end if;
 end if;
 update public.accounts set is_site_coordinator=p_granted,revision=revision+1,updated_at=now()
  where workspace_id=v_member.workspace_id and user_id=v_account.user_id;
 insert into public.site_coordinator_changes(workspace_id,person_id,granted,changed_by_person_id)
  values(v_member.workspace_id,p_volunteer_id,p_granted,v_person.id);
 v_result=jsonb_build_object('actionId',p_action_id,'volunteerId',p_volunteer_id,
  'isSiteCoordinator',p_granted,'accountRevision',v_account.revision+1);
 update public.action_receipts set target_id=p_volunteer_id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_set_site_coordinator(uuid,uuid,bigint,boolean) from public,anon,authenticated,service_role;
grant execute on function public.vitally_set_site_coordinator(uuid,uuid,bigint,boolean) to authenticated;

-- From 052 (vitally_deactivate_account); only the membership helper changes (065)
create or replace function public.vitally_deactivate_account(p_action_id uuid,p_volunteer_id uuid,p_expected_revision bigint) -- 052
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_account public.accounts;
 v_digest text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_volunteer_id is null or p_expected_revision is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','DEACTIVATE_ACCOUNT','volunteerId',p_volunteer_id,
  'expectedRevision',p_expected_revision,'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'DEACTIVATE_ACCOUNT',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 perform vitally_private.expire_invitations(v_member.workspace_id);
 if not exists(select 1 from public.people p where p.workspace_id=v_member.workspace_id and p.id=p_volunteer_id) then
  raise sqlstate 'VT002' using message='NOT_FOUND';
 end if;
 if p_volunteer_id=v_person.id then
  raise sqlstate 'VT007' using message='VALIDATION',detail='SELF';
 end if;
 select * into v_account from public.accounts
  where workspace_id=v_member.workspace_id and person_id=p_volunteer_id for update;
 if not found then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
 if v_account.is_site_coordinator -- 052
  and not vitally_private.is_site_coordinator(v_member.workspace_id,v_person.id) then -- 052
  raise sqlstate 'VT001' using message='FORBIDDEN'; -- 052
 end if; -- 052
 if v_account.revision<>p_expected_revision then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 perform vitally_private.deactivate_account(v_member.workspace_id,v_account.user_id,v_person.id); -- 052
 v_result=jsonb_build_object('actionId',p_action_id,'status','deactivated','accountRevision',v_account.revision+1);
 update public.action_receipts set target_id=p_volunteer_id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_deactivate_account(uuid,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.vitally_deactivate_account(uuid,uuid,bigint) to authenticated;

-- From 052 (vitally_save_season_settings); only the membership helper changes (065)
-- The source's check order puts the workspace lock after a check or a lookup; the lock is now taken first, before any check.
create or replace function public.vitally_save_season_settings(p_action_id uuid,p_expected_revision bigint,p_settings jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_settings public.season_settings;
 v_certificate text;
 v_documents text;
 v_digest text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null
  or not vitally_private.is_site_coordinator(v_member.workspace_id,v_person.id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_expected_revision is null or p_settings is null
  or jsonb_typeof(p_settings)<>'object' then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 v_certificate=vitally_private.season_link(p_settings->'certificateUploadUrl','certificateUploadUrl');
 v_documents=vitally_private.season_link(p_settings->'clientDocumentsUrl','clientDocumentsUrl');
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','SAVE_SEASON_SETTINGS',
  'expectedRevision',p_expected_revision,'certificateUploadUrl',v_certificate,'clientDocumentsUrl',v_documents,
  'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'SAVE_SEASON_SETTINGS',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 select * into v_settings from public.season_settings where workspace_id=v_member.workspace_id for update;
 if coalesce(v_settings.revision,0)<>p_expected_revision then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 if v_settings.workspace_id is null then
  insert into public.season_settings(workspace_id,certificate_upload_url,client_documents_url,updated_by_person_id)
   values(v_member.workspace_id,v_certificate,v_documents,v_person.id);
 else
  update public.season_settings set certificate_upload_url=v_certificate,client_documents_url=v_documents,
   revision=revision+1,updated_at=now(),updated_by_person_id=v_person.id
   where workspace_id=v_member.workspace_id;
 end if;
 v_result=vitally_private.season_settings_answer(v_member.workspace_id);
 update public.action_receipts set target_id=v_member.workspace_id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_save_season_settings(uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vitally_save_season_settings(uuid,bigint,jsonb) to authenticated;

-- From 052 (vitally_set_site_number); only the membership helper changes (065)
-- The source's check order puts the workspace lock after a check or a lookup; the lock is now taken first, before any check.
create or replace function public.vitally_set_site_number(p_action_id uuid,p_sidn text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_sidn text;
 v_digest text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null
  or not vitally_private.is_site_coordinator(v_member.workspace_id,v_person.id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 v_sidn=vitally_private.normalize_sidn(p_sidn);
 if v_sidn !~ '^S[0-9]{8}$' then
  raise sqlstate 'VT007' using message='VALIDATION',detail='SIDN_FORMAT';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','SET_SITE_NUMBER',
  'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'SET_SITE_NUMBER',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 perform vitally_private.set_site_number(v_member.workspace_id,v_sidn);
 select jsonb_build_object('set',true,'updatedAt',n.updated_at) into v_result
  from vitally_private.site_numbers n where n.workspace_id=v_member.workspace_id;
 update public.action_receipts set target_id=v_member.workspace_id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_set_site_number(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.vitally_set_site_number(uuid,text) to authenticated;

-- From 055 (vitally_start_next_season); the membership helper and the comments marked -- 065 change
create or replace function public.vitally_start_next_season(p_action_id uuid,p_expected_season smallint,p_typed_year smallint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_workspace public.workspaces;
 v_digest text;
 v_season smallint;
 v_open_cases integer;
 v_open_followups integer;
 v_claimed_help integer;
 v_unclaimed_help integer;
 v_default_from uuid;
 v_default_to uuid;
 v_user uuid;
 v_deactivated integer=0;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null
  or not vitally_private.is_site_coordinator(v_member.workspace_id,v_person.id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_expected_season is null or p_typed_year is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 -- The membership call above took the workspace lock first, so this check runs -- 065
 -- under it: removing a site coordinator and Deactivate take the same lock, so -- 065
 -- one that committed while this call waited is seen here. Still FORBIDDEN -- 065
 -- with no receipt. -- 065
 if not vitally_private.is_site_coordinator(v_member.workspace_id,v_person.id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 -- The memberships step 4 will deactivate, in user order, before the table
 -- locks: staff, with an invited or active account that isn't a site
 -- coordinator's (the same set as step 4's loop). A staff case write, which -- 065
 -- takes no workspace lock, takes FOR SHARE on its own membership first -- 065
 -- (require_membership), then its case or -- 065
 -- follow-up row. Without this, a write holding FOR SHARE and waiting on the
 -- table locks, and this call waiting on that FOR SHARE, would deadlock. A
 -- write already holding its membership finishes first; one that comes later
 -- waits here. The set can't change while this runs: granting or removing site
 -- coordinator, and every account change, take the workspace lock above.
 -- Site coordinators' memberships are not locked: this does not change them. -- 065
 -- Another site coordinator pressing Start, or saving Season settings, waits -- 065
 -- for the workspace lock holding nothing, since the membership call takes the -- 065
 -- lock first. Client memberships are not -- 065
 -- changed, so they are not locked either.
 perform 1 from public.memberships m
  join public.accounts a on a.workspace_id=m.workspace_id and a.user_id=m.user_id
  where m.workspace_id=v_member.workspace_id and m.access='staff'
   and a.status in ('invited','active') and not a.is_site_coordinator
  order by m.user_id for update of m;
 -- Case writes don't take the workspace lock, so without these the counts
 -- below could miss a case reopened, a follow-up opened or a help request
 -- claimed while the start runs. Writes already in flight finish first. A
 -- staff write that comes after is refused once this commits: a deactivated
 -- person's by the membership check (their membership is no longer active), a
 -- site coordinator's as PAST_SEASON (§1), since it reads the new
 -- current_season. Reads are not blocked.
 -- tools/admin/relabel-season.mjs locks cases the same way.
 lock table public.cases,public.admin_followups,public.assistance_items in exclusive mode;
 v_digest=encode(extensions.digest(jsonb_build_object('operation','START_NEXT_SEASON',
  'expectedSeason',p_expected_season,'typedYear',p_typed_year,'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'START_NEXT_SEASON',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 -- No key update, not update: a case RPC that has stored its receipt holds
 -- KEY SHARE on this row (the receipt's workspace key) and may be waiting on
 -- the table locks above, so FOR UPDATE could deadlock with it. The advisory
 -- lock already orders this against other writers of the row, and the updates
 -- below change no key column. The later locks (accounts, memberships,
 -- people, all without key changes) don't conflict with KEY SHARE either.
 select * into v_workspace from public.workspaces where id=v_member.workspace_id for no key update;
 if v_workspace.current_season<>p_expected_season then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 if p_typed_year<>p_expected_season+1 or p_expected_season+1>2100 then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 v_season=p_expected_season+1;
 -- The refusal counts (design D3): open cases in any season, since a past
 -- case left open could never be finished; help requests with no case carry
 -- over.
 select count(*) into v_open_cases from public.cases c
  where c.workspace_id=v_member.workspace_id and c.stage not in ('draft','accepted','closed');
 select count(*) into v_open_followups from public.admin_followups t
  where t.workspace_id=v_member.workspace_id and t.status='open';
 select count(*) into v_claimed_help from public.assistance_items a
  where a.workspace_id=v_member.workspace_id and a.status='assigned';
 select count(*) into v_unclaimed_help from public.assistance_items a
  where a.workspace_id=v_member.workspace_id and a.status='open' and a.case_id is not null;
 if v_open_cases+v_open_followups+v_claimed_help+v_unclaimed_help>0 then
  raise sqlstate 'VT004' using message='SEASON_NOT_FINISHED',
   detail=jsonb_build_object('openCases',v_open_cases,'openFollowups',v_open_followups,
    'claimedHelp',v_claimed_help,'unclaimedHelpOnCases',v_unclaimed_help)::text;
 end if;
 -- 1. The default follow-up person: the starter, unless a site coordinator.
 -- Before step 4, since open_work counts the default follow-up person.
 if v_workspace.default_followup_person_id is null
  or not vitally_private.is_site_coordinator(v_member.workspace_id,v_workspace.default_followup_person_id) then
  v_default_from=v_workspace.default_followup_person_id;
  v_default_to=v_person.id;
  update public.workspaces set default_followup_person_id=v_person.id where id=v_member.workspace_id;
 end if;
 -- 2. The season. Client numbers are per (workspace, season), so the new
 -- season's start at 1.
 update public.workspaces set current_season=v_season where id=v_member.workspace_id;
 -- 3. The starter on the new roster: no roles, no certificates, not new.
 insert into public.roster_entries(workspace_id,person_id,season,roles,added_by_person_id,is_new,photo_id_checked_at)
  values(v_member.workspace_id,v_person.id,v_season,'{}',v_person.id,false,null);
 -- 4. Every other staff sign-in, as Deactivate does. A refusal from it (such
 -- as OPEN_WORK) aborts the whole start; the counts above leave nothing that
 -- could cause one.
 for v_user in select a.user_id from public.accounts a
  join public.memberships m on m.workspace_id=a.workspace_id and m.user_id=a.user_id
  where a.workspace_id=v_member.workspace_id and m.access='staff'
   and a.status in ('invited','active') and not a.is_site_coordinator
  order by a.person_id
 loop
  -- The starter is a site coordinator (checked under the lock), so never in
  -- this set. If they were, the whole start is refused rather than leaving no
  -- one signed in to finish it.
  if v_user=v_member.user_id then
   raise sqlstate 'VT001' using message='FORBIDDEN';
  end if;
  perform vitally_private.deactivate_account(v_member.workspace_id,v_user,v_person.id);
  v_deactivated=v_deactivated+1;
 end loop;
 -- 5. The mirror: the people trigger (052) stores each person's new-season
 -- capabilities.
 update public.people set capabilities=capabilities where workspace_id=v_member.workspace_id;
 -- 6. The record.
 insert into public.season_starts(workspace_id,from_season,to_season,started_by_person_id,
   default_followup_from,default_followup_to,deactivated_count)
  values(v_member.workspace_id,p_expected_season,v_season,v_person.id,v_default_from,v_default_to,v_deactivated);
 -- 7. The receipt.
 v_result=jsonb_build_object('actionId',p_action_id,'season',v_season,'deactivated',v_deactivated,
  'defaultFollowupMoved',v_default_to is not null);
 update public.action_receipts set target_id=v_member.workspace_id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_start_next_season(uuid,smallint,smallint) from public,anon,authenticated,service_role;
grant execute on function public.vitally_start_next_season(uuid,smallint,smallint) to authenticated;

-- From 058 (vitally_save_schedule_settings); only the membership helper changes (065)
-- The source's check order puts the workspace lock after a check or a lookup; the lock is now taken first, before any check.
create or replace function public.vitally_save_schedule_settings(p_action_id uuid,p_expected_revision bigint,p_settings jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_settings public.schedule_settings;
 v_hours jsonb='{}'::jsonb;
 v_day record;
 v_preparers smallint;
 v_reviewers smallint;
 v_on_site smallint;
 v_digest text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null
  or not vitally_private.is_site_coordinator(v_member.workspace_id,v_person.id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_expected_revision is null or p_settings is null
  or jsonb_typeof(p_settings)<>'object' then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 if jsonb_typeof(p_settings->'siteHours') is distinct from 'object' then
  raise sqlstate 'VT007' using message='VALIDATION',detail='siteHours';
 end if;
 for v_day in select e.key,e.value from jsonb_each(p_settings->'siteHours') e order by e.key loop
  if not vitally_private.valid_site_hours(jsonb_build_object(v_day.key,v_day.value)) then
   raise sqlstate 'VT007' using message='VALIDATION',detail='siteHours.'||left(v_day.key,20);
  end if;
  v_hours=v_hours||jsonb_build_object(v_day.key,jsonb_build_object(
   'open',(v_day.value->>'open')::int,'close',(v_day.value->>'close')::int));
 end loop;
 v_preparers=vitally_private.schedule_target(p_settings#>'{targets,preparersNeeded}','preparersNeeded');
 v_reviewers=vitally_private.schedule_target(p_settings#>'{targets,reviewersNeeded}','reviewersNeeded');
 v_on_site=vitally_private.schedule_target(p_settings#>'{targets,onSiteNeeded}','onSiteNeeded');
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','SAVE_SCHEDULE_SETTINGS',
  'expectedRevision',p_expected_revision,'siteHours',v_hours,'preparersNeeded',v_preparers,
  'reviewersNeeded',v_reviewers,'onSiteNeeded',v_on_site,'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'SAVE_SCHEDULE_SETTINGS',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 select * into v_settings from public.schedule_settings where workspace_id=v_member.workspace_id for update;
 if coalesce(v_settings.revision,0)<>p_expected_revision then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 if v_settings.workspace_id is null then
  insert into public.schedule_settings(workspace_id,site_hours,preparers_needed,reviewers_needed,on_site_needed,updated_by_person_id)
   values(v_member.workspace_id,v_hours,v_preparers,v_reviewers,v_on_site,v_person.id);
 else
  update public.schedule_settings set site_hours=v_hours,preparers_needed=v_preparers,
   reviewers_needed=v_reviewers,on_site_needed=v_on_site,
   revision=revision+1,updated_at=now(),updated_by_person_id=v_person.id
   where workspace_id=v_member.workspace_id;
 end if;
 v_result=vitally_private.schedule_settings_answer(v_member.workspace_id);
 update public.action_receipts set target_id=v_member.workspace_id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_save_schedule_settings(uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vitally_save_schedule_settings(uuid,bigint,jsonb) to authenticated;

-- From 058 (vitally_save_shift); only the membership helper changes (065)
-- The source's check order puts the workspace lock after a check or a lookup; the lock is now taken first, before any check.
create or replace function public.vitally_save_shift(p_action_id uuid,p_shift_id uuid,p_expected_revision bigint,p_shift jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_workspace public.workspaces;
 v_shift public.shifts;
 v_receipt public.action_receipts;
 v_volunteer uuid;
 v_date date;
 v_start smallint;
 v_end smallint;
 v_role text;
 v_roles text[];
 v_hours jsonb;
 v_open int;
 v_close int;
 v_digest text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null
  or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_shift is null or jsonb_typeof(p_shift)<>'object'
  or (p_shift_id is null)<>(p_expected_revision is null) then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 if jsonb_typeof(p_shift->'volunteerId') is distinct from 'string'
  or (p_shift->>'volunteerId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
  raise sqlstate 'VT007' using message='VALIDATION',detail='volunteerId';
 end if;
 v_volunteer=(p_shift->>'volunteerId')::uuid;
 if jsonb_typeof(p_shift->'date') is distinct from 'string'
  or (p_shift->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
  raise sqlstate 'VT007' using message='VALIDATION',detail='date';
 end if;
 begin
  v_date=(p_shift->>'date')::date;
 exception when others then
  raise sqlstate 'VT007' using message='VALIDATION',detail='date';
 end;
 if to_char(v_date,'YYYY-MM-DD')<>(p_shift->>'date') then
  raise sqlstate 'VT007' using message='VALIDATION',detail='date';
 end if;
 if jsonb_typeof(p_shift->'startHour') is distinct from 'number'
  or (p_shift->>'startHour') !~ '^[0-9]{1,2}$' or (p_shift->>'startHour')::int>23 then
  raise sqlstate 'VT007' using message='VALIDATION',detail='startHour';
 end if;
 v_start=(p_shift->>'startHour')::int;
 if jsonb_typeof(p_shift->'endHour') is distinct from 'number'
  or (p_shift->>'endHour') !~ '^[0-9]{1,2}$' or (p_shift->>'endHour')::int>24
  or (p_shift->>'endHour')::int<=v_start then
  raise sqlstate 'VT007' using message='VALIDATION',detail='endHour';
 end if;
 v_end=(p_shift->>'endHour')::int;
 if jsonb_typeof(p_shift->'role') is distinct from 'string'
  or (p_shift->>'role') not in ('greeter','intaker','preparer','reviewer','admin') then
  raise sqlstate 'VT007' using message='VALIDATION',detail='role';
 end if;
 v_role=p_shift->>'role';
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','SAVE_SHIFT','shiftId',p_shift_id,
  'expectedRevision',p_expected_revision,'volunteerId',v_volunteer,'date',v_date,'startHour',v_start,
  'endHour',v_end,'role',v_role,'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'SAVE_SHIFT',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 if p_shift_id is not null then
  select * into v_shift from public.shifts
   where id=p_shift_id and workspace_id=v_member.workspace_id and removed_at is null for update;
  if not found then
   raise sqlstate 'VT002' using message='NOT_FOUND';
  end if;
  if v_shift.revision<>p_expected_revision then
   raise sqlstate 'VT003' using message='CONFLICT';
  end if;
  if v_shift.person_id<>v_volunteer then
   raise sqlstate 'VT007' using message='VALIDATION',detail='volunteerId';
  end if;
 end if;
 select * into v_workspace from public.workspaces where id=v_member.workspace_id;
 select r.roles into v_roles from public.roster_entries r
  where r.workspace_id=v_member.workspace_id and r.person_id=v_volunteer and r.season=v_workspace.current_season;
 if v_roles is null then
  raise sqlstate 'VT007' using message='VALIDATION',detail='NOT_ON_ROSTER';
 end if;
 if exists(select 1 from public.accounts a
  where a.workspace_id=v_member.workspace_id and a.person_id=v_volunteer and a.status='deactivated') then
  raise sqlstate 'VT007' using message='VALIDATION',detail='DEACTIVATED';
 end if;
 if not v_role=any(v_roles) then
  raise sqlstate 'VT007' using message='VALIDATION',detail='ROLE_NOT_HELD';
 end if;
 select s.site_hours->(extract(isodow from v_date)::int)::text into v_hours
  from public.schedule_settings s where s.workspace_id=v_member.workspace_id;
 if v_hours is null then
  raise sqlstate 'VT007' using message='VALIDATION',detail='SITE_CLOSED';
 end if;
 v_open=(v_hours->>'open')::int;
 v_close=(v_hours->>'close')::int;
 if v_start<v_open or v_end>v_close then
  raise sqlstate 'VT007' using message='VALIDATION',detail='OUTSIDE_SITE_HOURS';
 end if;
 if exists(select 1 from public.shifts x
  where x.workspace_id=v_member.workspace_id and x.person_id=v_volunteer and x.shift_date=v_date
   and x.removed_at is null and x.id is distinct from p_shift_id
   and x.start_hour<v_end and x.end_hour>v_start) then
  raise sqlstate 'VT007' using message='VALIDATION',detail='OVERLAP';
 end if;
 if p_shift_id is null then
  insert into public.shifts(workspace_id,season,person_id,shift_date,start_hour,end_hour,role,
    created_by_person_id,updated_by_person_id)
   values(v_member.workspace_id,v_workspace.current_season,v_volunteer,v_date,v_start,v_end,v_role,
    v_person.id,v_person.id)
   returning * into v_shift;
 else
  update public.shifts set shift_date=v_date,start_hour=v_start,end_hour=v_end,role=v_role,
   revision=revision+1,updated_at=now(),updated_by_person_id=v_person.id
   where id=p_shift_id returning * into v_shift;
 end if;
 v_result=jsonb_build_object('shiftId',v_shift.id,'revision',v_shift.revision);
 update public.action_receipts set target_id=v_shift.id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_save_shift(uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vitally_save_shift(uuid,uuid,bigint,jsonb) to authenticated;

-- From 058 (vitally_remove_shift); only the membership helper changes (065)
-- The source's check order puts the workspace lock after a check or a lookup; the lock is now taken first, before any check.
create or replace function public.vitally_remove_shift(p_action_id uuid,p_shift_id uuid,p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_shift public.shifts;
 v_receipt public.action_receipts;
 v_digest text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null
  or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_shift_id is null or p_expected_revision is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','REMOVE_SHIFT','shiftId',p_shift_id,
  'expectedRevision',p_expected_revision,'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'REMOVE_SHIFT',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 select * into v_shift from public.shifts
  where id=p_shift_id and workspace_id=v_member.workspace_id and removed_at is null for update;
 if not found then
  raise sqlstate 'VT002' using message='NOT_FOUND';
 end if;
 if v_shift.revision<>p_expected_revision then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 update public.shifts set removed_at=now(),revision=revision+1,updated_at=now(),updated_by_person_id=v_person.id
  where id=p_shift_id returning * into v_shift;
 v_result=jsonb_build_object('shiftId',v_shift.id,'revision',v_shift.revision,'removed',true);
 update public.action_receipts set target_id=v_shift.id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_remove_shift(uuid,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.vitally_remove_shift(uuid,uuid,bigint) to authenticated;

-- From 060 (vitally_check_in); only the membership helper changes (065)
-- The source's check order puts the workspace lock after a check or a lookup; the lock is now taken first, before any check.
create or replace function public.vitally_check_in(p_action_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_now timestamptz;
 v_row public.check_ins;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.check_in_person(v_member);
 if not vitally_private.can_check_in(v_person) then
  raise sqlstate 'VT009' using message='NOT_CLEARED';
 end if;
 if p_action_id is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'CHECK_IN',
  encode(extensions.digest(jsonb_build_object('operation','CHECK_IN','personId',v_person.id)::text,'sha256'),'hex'),
  v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 if (vitally_private.open_check_in(v_person.workspace_id,v_person.id)).id is not null then
  raise sqlstate 'VT007' using message='VALIDATION',detail='ALREADY_CHECKED_IN';
 end if;
 v_now=now();
 insert into public.check_ins(workspace_id,season,person_id,check_in_date,checked_in_at,
   created_at,created_by_person_id,updated_at,updated_by_person_id)
  select w.id,w.current_season,v_person.id,(v_now at time zone 'America/New_York')::date,v_now,
   v_now,v_person.id,v_now,v_person.id
  from public.workspaces w where w.id=v_person.workspace_id
  returning * into v_row;
 v_result=jsonb_build_object('open',jsonb_build_object('checkInId',v_row.id,'checkedInAt',to_jsonb(v_row.checked_in_at)));
 update public.action_receipts set target_id=v_row.id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_check_in(uuid) from public,anon,authenticated,service_role;
grant execute on function public.vitally_check_in(uuid) to authenticated;

-- From 060 (vitally_check_out); only the membership helper changes (065)
create or replace function public.vitally_check_out(p_action_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_open public.check_ins;
 v_row public.check_ins;
 v_now timestamptz;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.check_in_person(v_member);
 if not vitally_private.can_check_in(v_person) then
  raise sqlstate 'VT009' using message='NOT_CLEARED';
 end if;
 if p_action_id is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'CHECK_OUT',
  encode(extensions.digest(jsonb_build_object('operation','CHECK_OUT','personId',v_person.id)::text,'sha256'),'hex'),
  v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 v_open=vitally_private.open_check_in(v_person.workspace_id,v_person.id);
 if v_open.id is null then
  raise sqlstate 'VT007' using message='VALIDATION',detail='NOT_CHECKED_IN';
 end if;
 v_now=greatest(now(),v_open.checked_in_at+interval '1 microsecond');
 update public.check_ins set checked_out_at=v_now,revision=revision+1,updated_at=v_now,
   updated_by_person_id=v_person.id
  where id=v_open.id returning * into v_row;
 v_result=jsonb_build_object('checkInId',v_row.id,'checkedInAt',to_jsonb(v_row.checked_in_at),
  'checkedOutAt',to_jsonb(v_row.checked_out_at));
 update public.action_receipts set target_id=v_row.id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_check_out(uuid) from public,anon,authenticated,service_role;
grant execute on function public.vitally_check_out(uuid) to authenticated;

-- From 060 (vitally_save_check_in); only the membership helper changes (065)
-- The source's check order puts the workspace lock after a check or a lookup; the lock is now taken first, before any check.
create or replace function public.vitally_save_check_in(p_action_id uuid,p_check_in_id uuid,p_expected_revision bigint,p_check_in jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_workspace public.workspaces;
 v_row public.check_ins;
 v_new public.check_ins;
 v_receipt public.action_receipts;
 v_volunteer uuid;
 v_date date;
 v_in timestamptz;
 v_out timestamptz;
 v_end timestamptz;
 v_today date;
 v_digest text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null
  or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_check_in is null or jsonb_typeof(p_check_in)<>'object'
  or (p_check_in_id is null)<>(p_expected_revision is null) then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 -- volunteerId and date: required for an add, optional for an edit.
 if p_check_in_id is null or coalesce(jsonb_typeof(p_check_in->'volunteerId'),'null')<>'null' then
  if jsonb_typeof(p_check_in->'volunteerId') is distinct from 'string'
   or (p_check_in->>'volunteerId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
   raise sqlstate 'VT007' using message='VALIDATION',detail='volunteerId';
  end if;
  v_volunteer=(p_check_in->>'volunteerId')::uuid;
 end if;
 if p_check_in_id is null or coalesce(jsonb_typeof(p_check_in->'date'),'null')<>'null' then
  if jsonb_typeof(p_check_in->'date') is distinct from 'string'
   or (p_check_in->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
   raise sqlstate 'VT007' using message='VALIDATION',detail='date';
  end if;
  begin
   v_date=(p_check_in->>'date')::date;
  exception when others then
   raise sqlstate 'VT007' using message='VALIDATION',detail='date';
  end;
  if to_char(v_date,'YYYY-MM-DD')<>(p_check_in->>'date') then
   raise sqlstate 'VT007' using message='VALIDATION',detail='date';
  end if;
 end if;
 if jsonb_typeof(p_check_in->'checkedIn') is distinct from 'string'
  or (p_check_in->>'checkedIn') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
  raise sqlstate 'VT007' using message='VALIDATION',detail='checkedIn';
 end if;
 if not (p_check_in ? 'checkedOut') or (jsonb_typeof(p_check_in->'checkedOut')<>'null'
  and (jsonb_typeof(p_check_in->'checkedOut')<>'string'
   or (p_check_in->>'checkedOut') !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$')) then
  raise sqlstate 'VT007' using message='VALIDATION',detail='checkedOut';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','SAVE_CHECK_IN','checkInId',p_check_in_id,
  'expectedRevision',p_expected_revision,'volunteerId',v_volunteer,'date',v_date,
  'checkedIn',p_check_in->'checkedIn','checkedOut',p_check_in->'checkedOut','personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'SAVE_CHECK_IN',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 if p_check_in_id is not null then
  select * into v_row from public.check_ins
   where id=p_check_in_id and workspace_id=v_member.workspace_id and removed_at is null for update;
  if not found then
   raise sqlstate 'VT002' using message='NOT_FOUND';
  end if;
  if v_row.revision<>p_expected_revision then
   raise sqlstate 'VT003' using message='CONFLICT';
  end if;
  if v_volunteer is not null and v_volunteer<>v_row.person_id then
   raise sqlstate 'VT007' using message='VALIDATION',detail='volunteerId';
  end if;
  if v_date is not null and v_date<>v_row.check_in_date then
   raise sqlstate 'VT007' using message='VALIDATION',detail='date';
  end if;
  v_volunteer=v_row.person_id;
  v_date=v_row.check_in_date;
 end if;
 select * into v_workspace from public.workspaces where id=v_member.workspace_id;
 if not exists(select 1 from public.roster_entries r
  where r.workspace_id=v_member.workspace_id and r.person_id=v_volunteer and r.season=v_workspace.current_season) then
  raise sqlstate 'VT007' using message='VALIDATION',detail='NOT_ON_ROSTER';
 end if;
 if exists(select 1 from public.accounts a
  where a.workspace_id=v_member.workspace_id and a.person_id=v_volunteer and a.status='deactivated') then
  raise sqlstate 'VT007' using message='VALIDATION',detail='DEACTIVATED';
 end if;
 v_in=(v_date+(p_check_in->>'checkedIn')::time)::timestamp at time zone 'America/New_York';
 if jsonb_typeof(p_check_in->'checkedOut')='string' then
  v_out=case when (p_check_in->>'checkedOut')='24:00'
   then (v_date+1)::timestamp at time zone 'America/New_York'
   else (v_date+(p_check_in->>'checkedOut')::time)::timestamp at time zone 'America/New_York' end;
 end if;
 -- An edit that sends the minute already stored keeps the stored instant, its
 -- seconds included (design D4: a saved time stays as it is unless the admin
 -- changes that field). Otherwise an unchanged Save could move a volunteer's
 -- own 12:54:45 back to 12:54:00 and be refused OVERLAP or OUT_BEFORE_IN.
 if p_check_in_id is not null then
  if date_trunc('minute',v_row.checked_in_at at time zone 'America/New_York')
   =v_in at time zone 'America/New_York' then
   v_in=v_row.checked_in_at;
  end if;
  if v_out is not null and v_row.checked_out_at is not null
   and date_trunc('minute',v_row.checked_out_at at time zone 'America/New_York')
    =v_out at time zone 'America/New_York' then
   v_out=v_row.checked_out_at;
  end if;
 end if;
 if v_out is not null and v_out<=v_in then
  raise sqlstate 'VT007' using message='VALIDATION',detail='OUT_BEFORE_IN';
 end if;
 if v_in>now() or v_out>now() then
  raise sqlstate 'VT007' using message='VALIDATION',detail='IN_FUTURE';
 end if;
 -- The new span: to the check-out, else to the end the row would be counted
 -- to. For this check only, a check-in dated today with no check-out, this one
 -- or another, runs on with no end: its capped end is only an estimate, and it
 -- grows when the volunteer checks out.
 v_today=(now() at time zone 'America/New_York')::date;
 v_new.workspace_id=v_member.workspace_id;
 v_new.person_id=v_volunteer;
 v_new.check_in_date=v_date;
 v_new.checked_in_at=v_in;
 v_new.checked_out_at=v_out;
 if v_out is null and v_date=v_today then
  v_end='infinity';
 else
  select s.ends_at into v_end from vitally_private.check_in_span(v_new,now()) s;
 end if;
 if exists(select 1 from public.check_ins c
   cross join lateral vitally_private.check_in_span(c,now()) s
  where c.workspace_id=v_member.workspace_id and c.person_id=v_volunteer and c.check_in_date=v_date
   and c.removed_at is null and c.id is distinct from p_check_in_id
   and c.checked_in_at<v_end
   and v_in<case when c.checked_out_at is null and c.check_in_date=v_today
    then 'infinity'::timestamptz else s.ends_at end) then
  raise sqlstate 'VT007' using message='VALIDATION',detail='OVERLAP';
 end if;
 if p_check_in_id is null then
  insert into public.check_ins(workspace_id,season,person_id,check_in_date,checked_in_at,checked_out_at,
    created_by_person_id,updated_by_person_id,corrected_by_person_id)
   values(v_member.workspace_id,v_workspace.current_season,v_volunteer,v_date,v_in,v_out,
    v_person.id,v_person.id,v_person.id)
   returning * into v_row;
 else
  update public.check_ins set checked_in_at=v_in,checked_out_at=v_out,
   revision=revision+1,updated_at=now(),updated_by_person_id=v_person.id,corrected_by_person_id=v_person.id
   where id=p_check_in_id returning * into v_row;
 end if;
 v_result=vitally_private.check_in_item(v_row);
 update public.action_receipts set target_id=v_row.id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_save_check_in(uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vitally_save_check_in(uuid,uuid,bigint,jsonb) to authenticated;

-- From 060 (vitally_remove_check_in); only the membership helper changes (065)
-- The source's check order puts the workspace lock after a check or a lookup; the lock is now taken first, before any check.
create or replace function public.vitally_remove_check_in(p_action_id uuid,p_check_in_id uuid,p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_row public.check_ins;
 v_receipt public.action_receipts;
 v_digest text;
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null
  or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_check_in_id is null or p_expected_revision is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','REMOVE_CHECK_IN','checkInId',p_check_in_id,
  'expectedRevision',p_expected_revision,'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'REMOVE_CHECK_IN',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 select * into v_row from public.check_ins
  where id=p_check_in_id and workspace_id=v_member.workspace_id and removed_at is null for update;
 if not found then
  raise sqlstate 'VT002' using message='NOT_FOUND';
 end if;
 if v_row.revision<>p_expected_revision then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 update public.check_ins set removed_at=now(),revision=revision+1,updated_at=now(),updated_by_person_id=v_person.id
  where id=p_check_in_id returning * into v_row;
 v_result=jsonb_build_object('checkInId',v_row.id,'revision',v_row.revision);
 update public.action_receipts set target_id=v_row.id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_remove_check_in(uuid,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.vitally_remove_check_in(uuid,uuid,bigint) to authenticated;

-- From 061 (vitally_save_volunteer); only the membership helper changes (065)
create or replace function public.vitally_save_volunteer(p_action_id uuid,p_volunteer_id uuid,p_expected_revision bigint,p_volunteer jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_profile public.volunteer_profiles;
 v_entry public.roster_entries;
 v_digest text;
 v_key text;
 v_target_user uuid;
 v_target_id uuid=p_volunteer_id;
 v_season smallint;
 v_revision bigint=1;
 v_name text;
 v_email text;
 v_phone text;
 v_works text;
 v_other text;
 v_languages text[];
 v_requested text[];
 v_roles text[]='{}';
 v_role text;
 v_missing text[];
 v_certificates text[];
 v_is_new boolean;
 v_photo_checked_at timestamptz;
 v_stored_roles text[]='{}'; -- 052
 v_capabilities text[];
 v_cleared boolean;
 v_was_capable text[];
 v_was_cleared boolean;
 v_default_met boolean; -- 052
 v_caller_coordinator boolean; -- 052
 v_open_work jsonb;
 v_clear_13615 boolean=false; -- 053
 v_days text[]; -- 057
 v_result jsonb;
begin
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 -- The workspace admin check (design D2): a site coordinator, or the Admin -- 052
 -- role this season, cleared or not. -- 052
 if v_member.access<>'staff' or v_person.id is null or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if p_action_id is null or p_volunteer is null or jsonb_typeof(p_volunteer)<>'object'
  or (p_volunteer_id is null)<>(p_expected_revision is null) then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 -- The lock add_staff_member takes: an Edit and a roster link cannot deadlock,
 -- or link on an address that has just changed.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 v_digest=encode(extensions.digest(jsonb_build_object('operation','SAVE_VOLUNTEER','volunteerId',p_volunteer_id,
  'expectedRevision',p_expected_revision,'personId',v_person.id,'volunteer',p_volunteer)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'SAVE_VOLUNTEER',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 -- Only a site coordinator adds or removes the Admin role (design D3), -- 052
 -- refused after the receipt lookup, so a replay of a landed save returns its -- 061
 -- stored result although the stored roles have changed since. The refusal -- 061
 -- rolls the reserved receipt back with the rest, so none is stored. -- 061
 v_caller_coordinator=vitally_private.is_site_coordinator(v_member.workspace_id,v_person.id); -- 052
 if p_volunteer_id is not null then -- 052
  select r.roles into v_stored_roles from public.roster_entries r -- 052
   join public.workspaces w on w.id=r.workspace_id and w.current_season=r.season -- 052
   where r.workspace_id=v_member.workspace_id and r.person_id=p_volunteer_id; -- 052
 end if; -- 052
 if not v_caller_coordinator -- 052
  and ('admin'=any(coalesce(v_stored_roles,'{}'::text[])))<>(jsonb_typeof(p_volunteer->'roles')='array' and p_volunteer->'roles' ? 'admin') then -- 052
  raise sqlstate 'VT001' using message='ADMIN_ROLE'; -- 052
 end if; -- 052
 if p_volunteer_id is not null then
  select * into v_profile from public.volunteer_profiles
   where workspace_id=v_member.workspace_id and person_id=p_volunteer_id for update;
  if not found then
   raise sqlstate 'VT002' using message='NOT_FOUND';
  end if;
  if v_profile.revision<>p_expected_revision then
   raise sqlstate 'VT003' using message='CONFLICT';
  end if;
  v_revision=v_profile.revision+1;
 end if;

 -- The payload: exactly these keys, each of its type.
 if array(select k from jsonb_object_keys(p_volunteer) k order by k collate "C")
   not in (array['certificates','email','isNew','languages','name','otherLanguage','phone','photoIdChecked','roles','works']::text[], -- 057
    array['certificates','email','isNew','languages','name','otherLanguage','phone','photoIdChecked','roles','usualDays','works']::text[]) -- 057
  or jsonb_typeof(p_volunteer->'name')<>'string' or jsonb_typeof(p_volunteer->'email')<>'string'
  or jsonb_typeof(p_volunteer->'works')<>'string'
  or jsonb_typeof(p_volunteer->'phone') not in ('string','null')
  or jsonb_typeof(p_volunteer->'otherLanguage') not in ('string','null')
  or jsonb_typeof(p_volunteer->'isNew')<>'boolean'
  or jsonb_typeof(p_volunteer->'photoIdChecked')<>'boolean' then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 if p_volunteer ? 'usualDays' then -- 057
  if jsonb_typeof(p_volunteer->'usualDays')<>'array' -- 057
   or exists(select 1 from jsonb_array_elements(p_volunteer->'usualDays') e where jsonb_typeof(e)<>'string') then -- 057
   raise sqlstate 'VT007' using message='VALIDATION'; -- 057
  end if; -- 057
  v_days=array(select jsonb_array_elements_text(p_volunteer->'usualDays')); -- 057
  if not (v_days <@ array['mon','tue','wed','thu','fri','sat','sun']::text[]) -- 057
   or cardinality(v_days)<>(select count(distinct d) from unnest(v_days) d) then -- 057
   raise sqlstate 'VT007' using message='VALIDATION'; -- 057
  end if; -- 057
  v_days=array(select d from unnest(v_days) d order by array_position(array['mon','tue','wed','thu','fri','sat','sun'], d)); -- 057
 end if; -- 057
 foreach v_key in array array['languages','roles','certificates'] loop
  if jsonb_typeof(p_volunteer->v_key)<>'array'
   or exists(select 1 from jsonb_array_elements(p_volunteer->v_key) e where jsonb_typeof(e)<>'string') then
   raise sqlstate 'VT007' using message='VALIDATION';
  end if;
 end loop;
 v_name=btrim(p_volunteer->>'name',E' \t\n\r'); -- 057
 v_email=lower(btrim(p_volunteer->>'email'));
 v_phone=nullif(btrim(p_volunteer->>'phone'),'');
 v_works=p_volunteer->>'works';
 v_other=nullif(btrim(p_volunteer->>'otherLanguage'),'');
 v_languages=array(select jsonb_array_elements_text(p_volunteer->'languages'));
 v_requested=array(select jsonb_array_elements_text(p_volunteer->'roles'));
 v_certificates=array(select jsonb_array_elements_text(p_volunteer->'certificates'));
 v_is_new=(p_volunteer->'isNew')::boolean;
 if length(v_name) not between 1 and 80
  or length(v_email)>254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)+$'
  or length(v_phone)>30
  or v_works not in ('on_site','remote','on_site_and_remote')
  or not (v_languages <@ array['english','mandarin','cantonese','other']::text[])
  or cardinality(v_languages)<>(select count(distinct c) from unnest(v_languages) c)
  or length(v_other)>40
  or (v_other is not null)<>('other'=any(v_languages))
  or not (v_requested <@ array['greeter','intaker','preparer','reviewer','admin']::text[])
  or cardinality(v_requested)<>(select count(distinct c) from unnest(v_requested) c)
  or not (v_certificates <@ array['vsc','itqr','sc','basic','advanced']::text[])
  or cardinality(v_certificates)<>(select count(distinct c) from unnest(v_certificates) c) then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 if exists(select 1 from public.volunteer_profiles
  where workspace_id=v_member.workspace_id and email=v_email and person_id is distinct from p_volunteer_id) then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 select current_season into v_season from public.workspaces where id=v_member.workspace_id;
 if p_volunteer_id is not null then
  select user_id into v_target_user from public.people where id=p_volunteer_id; -- 052
  -- A sign-in's address belongs to its account.
  if v_target_user is not null and v_email<>v_profile.email then
   raise sqlstate 'VT007' using message='VALIDATION';
  end if;
  select * into v_entry from public.roster_entries
   where workspace_id=v_member.workspace_id and person_id=p_volunteer_id and season=v_season for update;
 end if;

 -- Each requested role against the ticked certificates. A role the entry
 -- already holds had its certificates (role_certificates_check), so one that
 -- lacks one now lost it in this save, and is dropped with it.
 foreach v_role in array v_requested loop
  v_missing=vitally_private.missing_certificates(v_role,v_certificates);
  if cardinality(v_missing)=0 then
   v_roles=v_roles||v_role;
  elsif not (v_role=any(coalesce(v_entry.roles,'{}'::text[]))) then
   raise sqlstate 'VT007' using message='ROLE_NEEDS',detail=v_role||': '||array_to_string(v_missing,', ');
  end if;
 end loop;
 -- Whether this save acts on a sent Form 13615 (design D4): the roles change as -- 053
 -- sets, or the confirmed certificates change, which includes an uploaded -- 053
 -- certificate being confirmed. Computed before the certificate writes. -- 053
 if v_entry.person_id is not null then -- 053
  v_clear_13615=array(select r from unnest(v_roles) r order by r collate "C") -- 053
    is distinct from array(select r from unnest(v_entry.roles) r order by r collate "C") -- 053
   or vitally_private.confirmed_certificates(v_member.workspace_id,v_target_id,v_season) -- 053
    is distinct from array(select c from unnest(v_certificates) c order by c collate "C") -- 053
   or exists(select 1 from public.certificates c where c.workspace_id=v_member.workspace_id -- 053
    and c.person_id=v_target_id and c.season=v_season and c.status='uploaded' and c.certificate=any(v_certificates)); -- 053
 end if; -- 053
 -- A photo ID check that stays ticked keeps its time.
 if (p_volunteer->'photoIdChecked')::boolean then
  v_photo_checked_at=coalesce(v_entry.photo_id_checked_at,now());
 end if;
 -- A non-site-coordinator cannot remove the Admin role by unticking a -- 052
 -- certificate it needs either (design D3). -- 052
 if not v_caller_coordinator and 'admin'=any(coalesce(v_entry.roles,'{}'::text[])) and not ('admin'=any(v_roles)) then -- 052
  raise sqlstate 'VT001' using message='ADMIN_ROLE'; -- 052
 end if; -- 052

 -- The open-work rule (design D7): the role capabilities and clearance -- 052
 -- now, before any write, against those of the would-be roles. -- 052
 -- Only what this save takes away counts: a capability the work -- 052
 -- needs that they hold now and would lose, or clearance they hold now and
 -- would lose while holding any work (then all of it is listed). A person
 -- who already lacks either can still be saved. A site coordinator meets -- 052
 -- the default follow-up person's need whatever their roles or clearance. -- 052
 if p_volunteer_id is not null then
  v_was_capable=vitally_private.role_capabilities(coalesce(v_entry.roles,'{}'::text[])); -- 052
  v_was_cleared=vitally_private.cleared(v_member.workspace_id,p_volunteer_id);
  v_capabilities=vitally_private.role_capabilities(v_roles); -- 052
  -- A site coordinator also needs SC ticked to stay cleared (design D6); an -- 052
  -- uploaded SC left unticked doesn't count. -- 052
  v_default_met=vitally_private.is_site_coordinator(v_member.workspace_id,p_volunteer_id); -- 052
  v_cleared=cardinality(v_roles)>0 and (not v_is_new or v_photo_checked_at is not null)
   and (not v_default_met or 'sc'=any(v_certificates)); -- 052
  select jsonb_agg(w.label) into v_open_work from vitally_private.open_work(v_member.workspace_id,p_volunteer_id) w
   where not (v_default_met and w.label='default follow-up person') and ( -- 052
    (v_was_cleared and not v_cleared) -- 052
    or (w.needs=any(v_was_capable) and not (w.needs=any(v_capabilities)))); -- 052
  if v_open_work is not null then
   raise sqlstate 'VT004' using message='OPEN_WORK',detail=v_open_work::text;
  end if;
 end if;

 begin
  if p_volunteer_id is null then
   insert into public.people(workspace_id,person_key,name,capabilities)
    values(v_member.workspace_id,'v_'||substr(replace(gen_random_uuid()::text,'-',''),1,12),v_name,'{}')
    returning id into v_target_id;
   insert into public.volunteer_profiles(workspace_id,person_id,email,phone,works,languages,other_language,usual_days) -- 057
    values(v_member.workspace_id,v_target_id,v_email,v_phone,v_works,v_languages,v_other,coalesce(v_days,'{}'::text[])); -- 057
  else
   update public.people set name=v_name where id=p_volunteer_id;
   update public.volunteer_profiles set email=v_email,phone=v_phone,works=v_works,languages=v_languages,
     other_language=v_other,usual_days=coalesce(v_days,usual_days),revision=v_revision,updated_at=now() -- 057
    where workspace_id=v_member.workspace_id and person_id=p_volunteer_id;
  end if;
  insert into public.roster_entries(workspace_id,person_id,season,roles,added_by_person_id,is_new,photo_id_checked_at)
   values(v_member.workspace_id,v_target_id,v_season,v_roles,v_person.id,v_is_new,v_photo_checked_at)
   on conflict(workspace_id,person_id,season) do update
    set roles=excluded.roles,is_new=excluded.is_new,photo_id_checked_at=excluded.photo_id_checked_at, -- 053
     form_13615_sent_at=case when v_clear_13615 then null else public.roster_entries.form_13615_sent_at end, -- 053
     form_13615_reviewed_at=case when v_clear_13615 then null else public.roster_entries.form_13615_reviewed_at end, -- 057
     form_13615_review_reason=case when v_clear_13615 then null else public.roster_entries.form_13615_review_reason end, -- 057
     photo_id_sent_at=case when (v_entry.photo_id_checked_at is null and v_photo_checked_at is not null) -- 053
       or (coalesce(v_entry.is_new,false) and not v_is_new) then null else public.roster_entries.photo_id_sent_at end, -- 053
     photo_id_reviewed_at=case when (v_entry.photo_id_checked_at is null and v_photo_checked_at is not null) -- 057
       or (coalesce(v_entry.is_new,false) and not v_is_new) then null else public.roster_entries.photo_id_reviewed_at end, -- 057
     photo_id_review_reason=case when (v_entry.photo_id_checked_at is null and v_photo_checked_at is not null) -- 057
       or (coalesce(v_entry.is_new,false) and not v_is_new) then null else public.roster_entries.photo_id_review_reason end; -- 057
  -- Only a confirmed certificate an admin has unticked is deleted: an uploaded
  -- one is the volunteer's own and stays (design D14). A sent certificate is
  -- inserted confirmed, or confirms an uploaded row; a confirmed row that stays
  -- ticked keeps its time and confirmer.
  delete from public.certificates where workspace_id=v_member.workspace_id and person_id=v_target_id
   and season=v_season and status='confirmed' and certificate<>all(v_certificates);
  insert into public.certificates(workspace_id,person_id,season,certificate,status,confirmed_at,confirmed_by_person_id)
   select v_member.workspace_id,v_target_id,v_season,c,'confirmed',now(),v_person.id from unnest(v_certificates) c
   on conflict(workspace_id,person_id,season,certificate) do update
    set status='confirmed',confirmed_at=excluded.confirmed_at,confirmed_by_person_id=excluded.confirmed_by_person_id
    where public.certificates.status='uploaded';
 exception when unique_violation then
  raise sqlstate 'VT007' using message='VALIDATION';
 end;
 v_result=jsonb_build_object('actionId',p_action_id,'personId',v_target_id,'revision',v_revision);
 update public.action_receipts set target_id=v_target_id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_save_volunteer(uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vitally_save_volunteer(uuid,uuid,bigint,jsonb) to authenticated;

-- From 063 (vitally_remove_from_roster); the membership helper and the comments marked -- 065 change
create or replace function public.vitally_remove_from_roster(p_action_id uuid,p_volunteer_id uuid,p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_receipt public.action_receipts;
 v_profile public.volunteer_profiles;
 v_entry public.roster_entries;
 v_account public.accounts;
 v_stored_roles text[];
 v_digest text;
 v_open_work jsonb;
 v_deactivated boolean=false;
 v_shifts_removed integer=0;
 v_check_ins_closed integer=0; -- 063
 v_result jsonb;
begin
 -- 1. A workspace admin: a site coordinator, or the Admin role this season,
 -- cleared or not (052).
 v_member=vitally_private.require_membership_under_workspace_lock(); -- 065
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null or not vitally_policy.is_workspace_admin(v_member.workspace_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 -- 2. A malformed envelope cannot be digested or reserved. Then the caller's
 -- own row (design D3), before ADMIN_ROLE: every admin who isn't a site
 -- coordinator holds the Admin role, so after it they would never see SELF.
 if p_action_id is null or p_volunteer_id is null or p_expected_revision is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 if p_volunteer_id=v_person.id then
  raise sqlstate 'VT007' using message='VALIDATION',detail='SELF';
 end if;
 -- 3. The workspace lock, which the membership call above took first (065), as -- 065
 -- Save, the account RPCs and Start next season do too. Then the person's -- 065
 -- membership, if step 14 will deactivate it (063 design D5), before their profile. -- 065
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_member.workspace_id::text,0));
 perform 1 from public.memberships m
  join public.accounts a on a.workspace_id=m.workspace_id and a.user_id=m.user_id
  where m.workspace_id=v_member.workspace_id and a.person_id=p_volunteer_id
   and a.status in ('invited','active') and not a.is_site_coordinator
  for update of m;
 -- 4. The receipt, before the revision is compared: a repeated action id -- 063
 -- returns the stored answer although its revision is now stale. -- 063
 v_digest=encode(extensions.digest(jsonb_build_object('operation','REMOVE_FROM_ROSTER','volunteerId',p_volunteer_id,
  'expectedRevision',p_expected_revision,'personId',v_person.id)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,'REMOVE_FROM_ROSTER',v_digest,v_person.id);
 if v_receipt.receipt is not null then
  return v_receipt.receipt;
 end if;
 -- 5. Removal takes the Admin role away, which only a site coordinator may do -- 063
 -- (052 rule 3, design D3). Refused after the receipt lookup, as Save is since -- 063
 -- 061, so a replay of a landed removal returns its stored result although the -- 063
 -- stored roles have changed since (#300). The refusal rolls the reserved -- 063
 -- receipt back with the rest, so none is stored. From the stored roles of the -- 063
 -- current-season entry. -- 063
 select r.roles into v_stored_roles from public.roster_entries r -- 063
  join public.workspaces w on w.id=r.workspace_id and w.current_season=r.season -- 063
  where r.workspace_id=v_member.workspace_id and r.person_id=p_volunteer_id; -- 063
 if 'admin'=any(coalesce(v_stored_roles,'{}'::text[])) -- 063
  and not vitally_private.is_site_coordinator(v_member.workspace_id,v_person.id) then -- 063
  raise sqlstate 'VT001' using message='ADMIN_ROLE'; -- 063
 end if; -- 063
 -- 6. An invitation past its expiry is cancelled first, as the other account
 -- RPCs do, so step 14 sees the account as it now stands. -- 063
 perform vitally_private.expire_invitations(v_member.workspace_id);
 -- 7. The profile, whose revision the Edit drawer holds (design D5).
 select * into v_profile from public.volunteer_profiles
  where workspace_id=v_member.workspace_id and person_id=p_volunteer_id for update;
 if not found then
  raise sqlstate 'VT002' using message='NOT_FOUND';
 end if;
 if v_profile.revision<>p_expected_revision then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 -- 8. The current-season entry. Earlier seasons' entries are never touched.
 select r.* into v_entry from public.roster_entries r
  join public.workspaces w on w.id=r.workspace_id and w.current_season=r.season
  where r.workspace_id=v_member.workspace_id and r.person_id=p_volunteer_id
  for update of r;
 if not found then
  raise sqlstate 'VT002' using message='NOT_FOUND';
 end if;
 -- 9. Only a site coordinator removes a site coordinator, as only one
 -- deactivates one (052, design D3).
 if vitally_private.is_site_coordinator(v_member.workspace_id,p_volunteer_id)
  and not vitally_private.is_site_coordinator(v_member.workspace_id,v_person.id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 -- 10. All of the open work, before anything is written. Save excuses a site
 -- coordinator who is the default follow-up person; removal does not, since it
 -- leaves them with no roles.
 select jsonb_agg(w.label) into v_open_work from vitally_private.open_work(v_member.workspace_id,p_volunteer_id) w;
 if v_open_work is not null then
  raise sqlstate 'VT004' using message='OPEN_WORK',detail=v_open_work::text;
 end if;
 -- 11. The entry, and with it the season's certificates (on delete cascade)
 -- and the sent and reviewed fields. The mirror trigger (052) empties
 -- people.capabilities. The person and profile, usual days included, stay.
 delete from public.roster_entries
  where workspace_id=v_entry.workspace_id and person_id=v_entry.person_id and season=v_entry.season;
 -- 12. The person's live shifts this season from today on, where today is the
 -- America/New_York date as in 058 (design D12). Shifts refer to people, not
 -- to the entry, so without this they would stay on the Schedule, tagged Not
 -- cleared and Role removed, under the person's name. They are marked removed
 -- as Remove shift does, so Realtime announces each as an UPDATE and open
 -- Schedule windows re-read. Earlier days stay, so this week's hours on
 -- Workload still count what was worked. A shift already removed is left.
 update public.shifts set removed_at=now(),revision=revision+1,updated_at=now(),updated_by_person_id=v_person.id
  where workspace_id=v_member.workspace_id and person_id=p_volunteer_id and season=v_entry.season
   and removed_at is null and shift_date>=(now() at time zone 'America/New_York')::date;
 get diagnostics v_shifts_removed=row_count;
 -- 13. The person's open check-in from today, checked out at this moment as the -- 063
 -- remover's correction (design D1-D3), so it doesn't stay open with nobody -- 063
 -- able to close it. The predicate is open_check_in's: a live row, no -- 063
 -- check-out, on today's America/New_York date. An earlier day's open row stays, -- 063
 -- missed to its day's end, as it already counts. The check-out is the -- 063
 -- later of now and a microsecond after the check-in, as vitally_check_out -- 063
 -- has it, for check_ins_out_after_in. The row reads as Corrected with the -- 063
 -- remover's name, and the UPDATE is a Realtime event, so open Schedules -- 063
 -- re-read. The workspace lock is held, as every writer of check_ins takes -- 063
 -- it first (design D5). -- 063
 update public.check_ins set checked_out_at=greatest(now(),checked_in_at+interval '1 microsecond'), -- 063
  revision=revision+1,updated_at=now(),updated_by_person_id=v_person.id,corrected_by_person_id=v_person.id -- 063
  where workspace_id=v_member.workspace_id and person_id=p_volunteer_id and removed_at is null -- 063
   and checked_out_at is null and check_in_date=(now() at time zone 'America/New_York')::date; -- 063
 get diagnostics v_check_ins_closed=row_count; -- 063
 -- 14. The account, as Deactivate does (design D1, D2). Skipped with no -- 063
 -- account, or one already deactivated (design D6): deactivate_account would
 -- raise INVALID_TRANSITION there, and a Remove racing a Deactivate in another
 -- window must either succeed or get CONFLICT. If Deactivate ran first, this
 -- succeeds and skips it; if this ran first, deactivate_account raised the
 -- account revision, so Deactivate's own check answers CONFLICT. A site
 -- coordinator's account is never passed to it either: it would clear their
 -- mark and record a change, or refuse LAST_SITE_COORDINATOR. They stay a
 -- site coordinator, with no roles this season.
 select * into v_account from public.accounts
  where workspace_id=v_member.workspace_id and person_id=p_volunteer_id for update;
 if found and v_account.status in ('invited','active') and not v_account.is_site_coordinator then
  perform vitally_private.deactivate_account(v_member.workspace_id,v_account.user_id,v_person.id);
  v_deactivated=true;
 end if;
 -- 15. The profile revision (design D5). Save inserts or updates the -- 063
 -- current-season entry, so without this a second admin's open drawer could
 -- save afterwards and quietly put the person back. With it, that save gets
 -- CONFLICT.
 update public.volunteer_profiles set revision=revision+1,updated_at=now()
  where workspace_id=v_member.workspace_id and person_id=p_volunteer_id;
 -- 16. The record (design D7, D12, D4). -- 063
 insert into public.roster_removals(workspace_id,season,person_id,removed_by_person_id,account_deactivated,shifts_removed,check_in_closed) -- 063
  values(v_member.workspace_id,v_entry.season,p_volunteer_id,v_person.id,v_deactivated,v_shifts_removed,v_check_ins_closed>0); -- 063
 -- 17. The receipt. -- 063
 v_result=jsonb_build_object('actionId',p_action_id,'volunteerId',p_volunteer_id,
  'revision',v_profile.revision+1,'accountDeactivated',v_deactivated,'shiftsRemoved',v_shifts_removed);
 update public.action_receipts set target_id=p_volunteer_id,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_remove_from_roster(uuid,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.vitally_remove_from_roster(uuid,uuid,bigint) to authenticated;

