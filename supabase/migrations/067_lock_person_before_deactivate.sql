-- 067: Deactivate locks the person's membership and current-season roster
-- entry FOR UPDATE before it reads their open work (#318, found in the review
-- of #317). A bug fix: no RPC's arguments, answers or error codes change.
--
-- vitally_deactivate_account (065) took the workspace lock, then the account
-- FOR UPDATE, and vitally_private.deactivate_account (052) read
-- vitally_private.open_work. Neither lock is one a work-giving path takes:
--   - a claim holds the claimer's membership FOR SHARE (require_membership),
--     so Deactivate waited only at its last statement, the memberships update,
--     after the open-work check had passed;
--   - an Assign holds the assignee's current-season entry FOR SHARE (066), which
--     Deactivate never took.
-- A claim or an Assign committing in the same moment was not seen, and a
-- deactivated account kept the work. Now Deactivate follows Remove from
-- roster's order (063 design D5): under the workspace lock, the person's
-- membership FOR UPDATE, then their current-season entry FOR UPDATE (none this
-- season locks nothing, and such a person can't be given work), then the
-- account, and only then open_work:
--   - the work first: Deactivate waits on the membership (a claim) or the entry
--     (an Assign, or a new follow-up for the default follow-up person, 066 §4),
--     then reads the committed work and refuses with OPEN_WORK;
--   - Deactivate first: a claim waits on its membership and then finds it
--     inactive (FORBIDDEN); an Assign waits on the entry and then finds the
--     account deactivated, so vitally_private.cleared is false (INELIGIBLE).
-- The account is no longer the first row Deactivate locks after the workspace
-- lock, but nothing that locks an account outside the workspace lock goes on to
-- wait on a membership or an entry Deactivate takes.
--
-- The locks are in the public RPC, not in vitally_private.deactivate_account.
-- Its other two callers already lock in their own order before they reach it:
--   - vitally_remove_from_roster (065) locks the membership FOR UPDATE, the
--     profile, then the entry FOR UPDATE, and reads open_work itself before it
--     deletes the entry and deactivates;
--   - vitally_start_next_season (065) locks every membership it will deactivate
--     FOR UPDATE, then the cases, follow-ups and help requests tables in
--     exclusive mode, before it counts the open work. An Assign or a case
--     claim acts on an open case, which the count refuses on
--     (SEASON_NOT_FINISHED) whichever comes first. A help request with no case
--     carries over, so its claim either finishes first and is counted as
--     claimed (SEASON_NOT_FINISHED), or waits on the claimer's membership and
--     then finds it inactive (FORBIDDEN). A new follow-up is a row in a locked
--     table, and the default follow-up person changes only under the workspace
--     lock. So it doesn't race this way, and is unchanged.
-- Inside the private function the locks would come after the public RPC's own
-- account lock, the order this change moves away from.
--
-- The lock order for Deactivate is now: the workspace lock, the caller's
-- membership FOR SHARE, the person's membership FOR UPDATE, their entry FOR
-- UPDATE, then the account. No cycle: a claim takes its membership first, and
-- an Assign takes the entry last, so neither holds what Deactivate takes next
-- while it waits on Deactivate; Save, Remove from roster, Start next season and
-- set_default_followup take the workspace lock first, so they never interleave
-- with it.
--
-- vitally_deactivate_account, from 065 (itself from 052), with the changed
-- lines marked -- 067.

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
 -- The person's membership, then their current-season roster entry, both FOR -- 067
 -- UPDATE, before the account and the open work (#318). A claim holds the -- 067
 -- membership FOR SHARE and an Assign holds the entry FOR SHARE, so one in -- 067
 -- flight finishes first and deactivate_account's open_work sees its work; -- 067
 -- one that comes later waits here, then is refused. -- 067
 perform 1 from public.memberships m -- 067
  join public.accounts a on a.workspace_id=m.workspace_id and a.user_id=m.user_id -- 067
  where m.workspace_id=v_member.workspace_id and a.person_id=p_volunteer_id -- 067
  for update of m; -- 067
 perform 1 from public.roster_entries r -- 067
  join public.workspaces w on w.id=r.workspace_id and w.current_season=r.season -- 067
  where r.workspace_id=v_member.workspace_id and r.person_id=p_volunteer_id -- 067
  for update of r; -- 067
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
