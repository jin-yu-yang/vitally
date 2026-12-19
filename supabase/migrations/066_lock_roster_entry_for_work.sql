-- 066: Every path that gives a person work locks their current-season roster
-- entry FOR SHARE before it reads their capabilities or clearance (#312, from
-- #274 and #193 item 1). A bug fix: no RPC's arguments, answers or error codes
-- change.
--
-- vitally_save_volunteer (065) locks the volunteer's current-season entry FOR
-- UPDATE, then reads vitally_private.open_work and their capabilities. A claim
-- or an assignment took no lock Save waits on, so one committing in the same
-- moment was not seen, and a save that dropped the role (or the clearance) the
-- work needs could leave the person holding the work without it. Now:
--   - the work-giving path locks first: Save waits on the entry, and its next
--     statement reads the committed work and refuses with OPEN_WORK;
--   - Save locks first: the path waits on the entry, then reads the saved roles
--     and answers as it would have had the save landed before it started:
--     INELIGIBLE, NOT_CLEARED or VALIDATION where they no longer allow it.
-- Remove from roster reads open_work after its own entry lock, so it sees the
-- work the same way. Deactivate locks the account, not the entry, before it
-- reads open_work; this change leaves it as it is.
--
-- The paths, against the five kinds of work in vitally_private.open_work (055),
-- from a search of every function's latest definition for writes to
-- cases.preparer_id and reviewer_id, admin_followups.assignee_person_id,
-- workspaces.default_followup_person_id and assistance_items.assignee_person_id:
--   1. Preparation: CLAIM_PREPARATION (act_claim_preparation, 003) and the
--      Workload's Assign and Reassign (act_assign_case, 046);
--   2. Review: CLAIM_REVIEW (act_claim_review, 006) and act_assign_case;
--   3. A follow-up, always assigned to the default follow-up person:
--      act_escalate_contact, act_approve_review, act_close_case and
--      act_withdraw (all 052);
--   4. The default follow-up person: set_default_followup (052), and
--      vitally_start_next_season (065);
--   5. A help request: the assistance CLAIM (act_assistance_claim, 005).
-- act_assign_case is the only caller of require_cleared_assignee (045). Not
-- changed here:
--   - act_claim_preparation, act_claim_review and act_assistance_claim: their
--     dispatchers, vitally_apply_action (046) and vitally_assistance_action
--     (055), take the lock, since check_authority and check_operation_authority
--     read the capabilities before the act runs;
--   - vitally_start_next_season: it makes the site coordinator who starts the
--     season the default follow-up person, under the workspace lock Save also
--     takes, and Save never counts that against a site coordinator;
--   - initialize_workspace (052) checks the default but doesn't set one, and
--     hand_to_review and act_request_corrections only clear reviewer_id.
--
-- The lock order. A claim: its membership (require_membership), the case or
-- help request, then the entry; no workspace lock. An assignment or a new
-- follow-up: the caller's membership, the case, then the other person's entry.
-- set_default_followup: the workspace lock, then the entry. Save: the
-- workspace lock, the caller's membership, the profile, then the entry. Remove
-- from roster: the workspace lock, the caller's and the person's memberships,
-- the profile, the entry, the check-in, the account. Deactivate: the workspace
-- lock, the caller's membership, the account, then the person's membership
-- (its update). Start next season: the workspace
-- lock, the memberships, the cases, follow-ups and help requests tables, the
-- workspace row; it locks no current-season entry. No cycle: nothing that
-- locks an entry to change it (Save, Remove, Mark sent, Mark reviewed, the
-- certificate trigger) goes on to wait on a case, a help request or the
-- workspace lock, and none of the functions below reaches the workspace lock
-- after taking the entry.
--
-- In order:
--   §1 vitally_private.lock_roster_entry(workspace, person), new;
--   §2 the dispatchers vitally_apply_action (046) and vitally_assistance_action
--      (055), for the three claims;
--   §3 act_assign_case (046);
--   §4 act_escalate_contact, act_approve_review, act_close_case and
--      act_withdraw (052), before the default follow-up person is checked;
--   §5 set_default_followup (052).
-- Each is its latest definition with the changed lines marked -- 066. A plpgsql
-- PERFORM sets FOUND, so the checks after the lock test the row's id (a primary
-- key, null only when no row was found) instead of FOUND.

-- ---------------------------------------------------------------------------
-- §1. The helper. FOR SHARE: two paths giving the same person work don't wait
-- on each other, and a write to the entry waits on both. No entry this season
-- locks nothing, and such a person has no capabilities to check.

create function vitally_private.lock_roster_entry(p_workspace_id uuid,p_person_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.roster_entries r
  join public.workspaces w on w.id=r.workspace_id and w.current_season=r.season
  where r.workspace_id=p_workspace_id and r.person_id=p_person_id
  for share of r;
end;
$$;
revoke all on function vitally_private.lock_roster_entry(uuid,uuid) from public,anon,authenticated,service_role;

-- ---------------------------------------------------------------------------
-- §2. The dispatchers.

-- public.vitally_apply_action, from 046_volunteer_workload.sql.
create or replace function public.vitally_apply_action(p_action_id uuid,p_case_id uuid,p_expected_revision bigint,p_type text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_receipt public.action_receipts;
 v_case public.cases;
 v_person public.people;
 v_outcome jsonb;
 v_digest text;
begin
 v_member=vitally_private.require_membership();
 v_person=vitally_private.acting_person(v_member);
 perform vitally_private.require_cleared(v_member);
 -- A malformed envelope cannot be digested or reserved; payload contents are
 -- still whitelisted at step 5, after the target and authority checks.
 if p_action_id is null or p_case_id is null or p_expected_revision is null or p_type is null
  or p_payload is null or jsonb_typeof(p_payload)<>'object' then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 v_digest=encode(extensions.digest(jsonb_build_object('operation',p_type,'caseId',p_case_id,'expectedRevision',p_expected_revision,'personId',v_person.id,'payload',p_payload)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,p_type,v_digest,v_person.id);
 -- An identical accepted replay returns its receipt after the current membership
 -- and operation-authority checks, without repeating the mutation and without
 -- reaching the target, which may since have been deleted.
 if v_receipt.receipt is not null then
  perform vitally_private.check_operation_authority(v_member,v_person.id,p_type);
  return v_receipt.receipt;
 end if;
 v_case=vitally_private.lock_case(v_member,p_case_id);
 -- A claim locks the claimer's current-season roster entry FOR SHARE, then -- 066
 -- checks their clearance again; check_authority reads their capabilities -- 066
 -- under the lock (#312). -- 066
 if p_type in ('CLAIM_PREPARATION','CLAIM_REVIEW') then -- 066
  perform vitally_private.lock_roster_entry(v_member.workspace_id,v_person.id); -- 066
  perform vitally_private.require_cleared(v_member); -- 066
 end if; -- 066
 v_person=vitally_private.check_authority(v_member,v_case,v_person.id,p_type);
 if v_case.revision<>p_expected_revision then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 perform vitally_private.check_payload(p_type,p_payload);
 perform vitally_private.check_related(v_case,p_type,p_payload);
 case p_type
  when 'SAVE_ANSWERS' then v_outcome=vitally_private.act_save_answers(v_member,v_case,v_person,p_payload);
  when 'SUBMIT' then v_outcome=vitally_private.act_submit(v_member,v_case,v_person,p_payload);
  when 'VERIFY_INTAKE' then v_outcome=vitally_private.act_verify_intake(v_member,v_case,v_person,p_payload);
  when 'CLAIM_PREPARATION' then v_outcome=vitally_private.act_claim_preparation(v_member,v_case,v_person,p_payload);
  when 'REQUEST_DOCUMENT' then v_outcome=vitally_private.act_request_document(v_member,v_case,v_person,p_payload);
  when 'RESPOND_DOCUMENT' then v_outcome=vitally_private.act_respond_document(v_member,v_case,v_person,p_payload);
  when 'RECORD_DOCUMENT_RESPONSE' then v_outcome=vitally_private.act_record_document_response(v_member,v_case,v_person,p_payload);
  when 'VERIFY_DOCUMENT' then v_outcome=vitally_private.act_verify_document(v_member,v_case,v_person,p_payload);
  when 'ESCALATE_CONTACT' then v_outcome=vitally_private.act_escalate_contact(v_member,v_case,v_person,p_payload);
  when 'RECORD_CONTACT' then v_outcome=vitally_private.act_record_contact(v_member,v_case,v_person,p_payload);
  when 'RESOLVE_FOLLOWUP' then v_outcome=vitally_private.act_resolve_followup(v_member,v_case,v_person,p_payload);
  when 'SUBMIT_REVIEW' then v_outcome=vitally_private.act_submit_review(v_member,v_case,v_person,p_payload);
  when 'CLAIM_REVIEW' then v_outcome=vitally_private.act_claim_review(v_member,v_case,v_person,p_payload);
  when 'REQUEST_CORRECTIONS' then v_outcome=vitally_private.act_request_corrections(v_member,v_case,v_person,p_payload);
  when 'RESUBMIT_REVIEW' then v_outcome=vitally_private.act_resubmit_review(v_member,v_case,v_person,p_payload);
  when 'APPROVE_REVIEW' then v_outcome=vitally_private.act_approve_review(v_member,v_case,v_person,p_payload);
  when 'RECORD_REVIEW_CONTACT' then v_outcome=vitally_private.act_record_review_contact(v_member,v_case,v_person,p_payload);
  when 'REMIND' then v_outcome=vitally_private.act_remind(v_member,v_case,v_person,p_payload);
  when 'CLOSE_CASE' then v_outcome=vitally_private.act_close_case(v_member,v_case,v_person,p_payload);
  when 'START_SCREENING' then v_outcome=vitally_private.act_start_screening(v_member,v_case,v_person,p_payload); -- 032
  when 'MARK_READY_TO_EFILE' then v_outcome=vitally_private.act_mark_ready_to_efile(v_member,v_case,v_person,p_payload); -- 032
  when 'MARK_EFILED' then v_outcome=vitally_private.act_mark_efiled(v_member,v_case,v_person,p_payload); -- 032
  when 'RECORD_FILING_RESULT' then v_outcome=vitally_private.act_record_filing_result(v_member,v_case,v_person,p_payload); -- 035
  when 'RETURN_TO_SIGNING' then v_outcome=vitally_private.act_return_to_signing(v_member,v_case,v_person,p_payload); -- 035
  when 'REQUEST_DOCUMENTS_AT_INTAKE' then v_outcome=vitally_private.act_request_documents_at_intake(v_member,v_case,v_person,p_payload); -- 036
  when 'PUT_ON_HOLD' then v_outcome=vitally_private.act_put_on_hold(v_member,v_case,v_person,p_payload); -- 036
  when 'RESUME_FROM_HOLD' then v_outcome=vitally_private.act_resume_from_hold(v_member,v_case,v_person,p_payload); -- 036
  when 'WITHDRAW' then v_outcome=vitally_private.act_withdraw(v_member,v_case,v_person,p_payload); -- 036
  when 'UPDATE_CONTACT' then v_outcome=vitally_private.act_update_contact(v_member,v_case,v_person,p_payload);
  when 'RECORD_MATERIALS' then v_outcome=vitally_private.act_record_materials(v_member,v_case,v_person,p_payload);
  when 'SET_DOCUMENT_CARD' then v_outcome=vitally_private.act_set_document_card(v_member,v_case,v_person,p_payload);
  when 'SET_DOCUMENT_GROUP' then v_outcome=vitally_private.act_set_document_group(v_member,v_case,v_person,p_payload);
  when 'SAVE_PREPARER_FIELDS' then v_outcome=vitally_private.act_save_preparer_fields(v_member,v_case,v_person,p_payload); -- 039
  when 'ASSIGN_CASE' then v_outcome=vitally_private.act_assign_case(v_member,v_case,v_person,p_payload); -- 046
  else raise sqlstate 'VT007' using message='VALIDATION';
 end case;
 return vitally_private.commit_action(v_member,v_case,v_person,p_action_id,p_type,v_outcome,v_receipt);
end;
$$;
revoke all on function public.vitally_apply_action(uuid,uuid,bigint,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vitally_apply_action(uuid,uuid,bigint,text,jsonb) to authenticated;

-- public.vitally_assistance_action, from 055_start_next_season.sql.
create or replace function public.vitally_assistance_action(p_action_id uuid,p_item_id uuid,p_expected_revision bigint,p_type text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_receipt public.action_receipts;
 v_item public.assistance_items;
 v_person public.people;
 v_operation text;
 v_digest text;
 v_revision bigint;
begin
 v_member=vitally_private.require_membership();
 v_person=vitally_private.acting_person(v_member);
 perform vitally_private.require_cleared(v_member);
 -- A malformed envelope cannot be digested or reserved; the note is still
 -- checked at step 5, after the target and authority checks.
 if p_action_id is null or p_item_id is null or p_expected_revision is null or p_type is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 v_operation='ASSISTANCE:'||p_type;
 v_digest=encode(extensions.digest(jsonb_build_object('operation',v_operation,'itemId',p_item_id,'expectedRevision',p_expected_revision,'personId',v_person.id,'note',p_note)::text,'sha256'),'hex');
 v_receipt=vitally_private.reserve_receipt(v_member,p_action_id,v_operation,v_digest,v_person.id);
 -- An identical accepted replay returns its receipt after the current membership
 -- and operation-authority checks, without repeating the mutation and without
 -- reaching the target.
 if v_receipt.receipt is not null then
  perform vitally_private.check_operation_authority(v_member,v_person.id,v_operation);
  return v_receipt.receipt;
 end if;
 v_item=vitally_private.lock_assistance_item(v_member,p_item_id);
 if v_item.case_id is not null and exists(select 1 from public.cases c -- 055
   join public.workspaces w on w.id=c.workspace_id -- 055
   where c.workspace_id=v_item.workspace_id and c.id=v_item.case_id -- 055
    and c.season is not null and c.season<>w.current_season) then -- 055
  raise sqlstate 'VT004' using message='INVALID_TRANSITION',detail='PAST_SEASON'; -- 055
 end if; -- 055
 -- A claim locks the claimer's current-season roster entry FOR SHARE, then -- 066
 -- checks their clearance again; check_operation_authority reads their -- 066
 -- capabilities under the lock (#312). -- 066
 if p_type='CLAIM' then -- 066
  perform vitally_private.lock_roster_entry(v_member.workspace_id,v_person.id); -- 066
  perform vitally_private.require_cleared(v_member); -- 066
 end if; -- 066
 v_person=vitally_private.check_operation_authority(v_member,v_person.id,v_operation);
 if v_item.revision<>p_expected_revision then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 perform vitally_private.check_assistance_note(p_type,p_note);
 case p_type
  when 'CLAIM' then v_revision=vitally_private.act_assistance_claim(v_item,v_person);
  when 'RESOLVE' then v_revision=vitally_private.act_assistance_resolve(v_item,v_person,p_note);
  else raise sqlstate 'VT007' using message='VALIDATION';
 end case;
 return vitally_private.commit_assistance(p_action_id,v_item,v_revision,v_receipt);
end;
$$;
revoke all on function public.vitally_assistance_action(uuid,uuid,bigint,text,text) from public,anon,authenticated,service_role;
grant execute on function public.vitally_assistance_action(uuid,uuid,bigint,text,text) to authenticated;

-- ---------------------------------------------------------------------------
-- §3. The Workload's Assign and Reassign.

-- vitally_private.act_assign_case, from 046_volunteer_workload.sql.
create or replace function vitally_private.act_assign_case(p_member public.memberships,p_case public.cases,p_person public.people,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_slot text;
 v_person_id uuid;
 v_expected uuid;
 v_holder uuid;
 v_allowed boolean;
 v_assignee public.people;
begin
 v_slot=p_payload->>'slot';
 v_person_id=vitally_private.payload_uuid(p_payload,'personId');
 v_expected=vitally_private.payload_uuid(p_payload,'expectedHolderId');
 v_holder=case v_slot when 'preparer' then p_case.preparer_id else p_case.reviewer_id end;
 -- 0. The holder the admin saw is still the holder.
 if v_holder is distinct from v_expected then
  raise sqlstate 'VT003' using message='CONFLICT';
 end if;
 -- 1. The stage allows the slot; the current holder again is no change.
 if v_slot='preparer' then
  v_allowed=case when v_holder is null then p_case.stage='preparation_ready'
   else p_case.stage in ('preparing','corrections_required','review_ready','reviewing') end;
 else
  v_allowed=case when v_holder is null then p_case.stage='review_ready'
   else p_case.stage='reviewing' end;
 end if;
 if not v_allowed or v_holder is not distinct from v_person_id then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
 -- 2. The person, in the case's workspace, with effective capabilities.
 select * into v_assignee from public.people where workspace_id=p_case.workspace_id and id=v_person_id;
 if not found then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 -- The assignee's current-season roster entry, FOR SHARE, before their -- 066
 -- capabilities and clearance are read below (#312). -- 066
 perform vitally_private.lock_roster_entry(p_case.workspace_id,v_assignee.id); -- 066
 v_assignee.capabilities=vitally_private.effective_capabilities(p_case.workspace_id,v_assignee.id);
 -- 3. Cleared.
 perform vitally_private.require_cleared_assignee(p_case.workspace_id,v_assignee.id);
 -- 4. The slot's effective capability.
 if not ((case v_slot when 'preparer' then 'prepare' else 'review' end)=any(v_assignee.capabilities)) then
  raise sqlstate 'VT006' using message='INELIGIBLE';
 end if;
 -- 5. Independence. require_review_eligibility checks participation first;
 -- its capability check cannot fail after step 4.
 if v_slot='reviewer' then
  perform vitally_private.require_review_eligibility(p_case,v_assignee);
 elsif p_case.reviewer_id is not distinct from v_assignee.id then
  raise sqlstate 'VT005' using message='SELF_REVIEW';
 end if;
 -- ------------------------------------------------------------------------
 -- Effects (design D5, D6). An Assign has the effects of the person's own
 -- claim, with the claim's client line; a Reassign keeps the stage, hands over
 -- the work in progress and adds no client line.
 if v_slot='preparer' then
  if v_holder is null then
   update public.cases set stage='preparing',preparer_id=v_assignee.id where id=p_case.id;
  else
   update public.cases set preparer_id=v_assignee.id where id=p_case.id;
  end if;
  -- The previous preparer stays a participant, so never this case's reviewer.
  insert into public.preparation_participants(workspace_id,case_id,person_id)
  values(p_case.workspace_id,p_case.id,v_assignee.id) on conflict do nothing;
 elsif v_holder is null then
  update public.cases set stage='reviewing',reviewer_id=v_assignee.id where id=p_case.id;
  insert into public.reviews(workspace_id,case_id,preparation_version,reviewer_person_id,status)
  values(p_case.workspace_id,p_case.id,p_case.preparation_version,v_assignee.id,'active');
 else
  -- The same active review passes to the new reviewer: its id, start time and
  -- preparation version are kept.
  update public.cases set reviewer_id=v_assignee.id where id=p_case.id;
  update public.reviews set reviewer_person_id=v_assignee.id
   where workspace_id=p_case.workspace_id and case_id=p_case.id and status='active';
  -- A reviewing case always has its active review; without one the invariant
  -- is broken, and the handover fails rather than leaving the case half moved.
  if not found then
   raise sqlstate 'VT004' using message='INVALID_TRANSITION';
  end if;
 end if;
 return jsonb_build_object('detail',jsonb_build_object('slot',v_slot,'personId',v_assignee.id,'previousPersonId',v_holder))
  || case when v_holder is not null then '{}'::jsonb
     when v_slot='preparer' then jsonb_build_object('message','A volunteer has started preparing your return.')
     else jsonb_build_object('message','An independent reviewer is checking your return.') end;
end;
$$;
revoke all on function vitally_private.act_assign_case(public.memberships,public.cases,public.people,jsonb) from public,anon,authenticated,service_role;

-- ---------------------------------------------------------------------------
-- §4. The actions that open a follow-up for the default follow-up person.

-- vitally_private.act_escalate_contact, from 052_season_settings.sql.
create or replace function vitally_private.act_escalate_contact(p_member public.memberships,p_case public.cases,p_person public.people,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_request public.document_requests;
 v_assignee public.people;
 v_followup uuid;
begin
 if p_case.stage not in ('preparing','corrections_required') then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
 perform vitally_private.require_case_preparer(p_case,p_person);
 select * into v_request from public.document_requests
  where workspace_id=p_case.workspace_id and case_id=p_case.id
   and id=vitally_private.payload_uuid(p_payload,'requestId') for update;
 -- One active task per unresolved request: repeated clicks add none.
 if v_request.status is distinct from 'open'
  or exists(select 1 from public.admin_followups t where t.request_id=v_request.id and t.status='open') then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
 -- The workspace's configured follow-up person, never a browser-supplied one.
 -- A missing or unqualified default is a setup error that creates no task.
 select p.* into v_assignee from public.people p
  join public.workspaces w on w.id=p.workspace_id and w.default_followup_person_id=p.id
  where w.id=p_case.workspace_id;
 perform vitally_private.lock_roster_entry(p_case.workspace_id,v_assignee.id); -- 066
 if v_assignee.id is null or not vitally_private.can_be_default_followup(p_case.workspace_id,v_assignee.id) then -- 052, 066
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 insert into public.admin_followups(workspace_id,case_id,request_id,assignee_person_id,reason,created_by_person_id)
 values(p_case.workspace_id,p_case.id,v_request.id,v_assignee.id,p_payload->>'reason',p_person.id)
 returning id into v_followup;
 -- Contact work is internal: staff notes never become client-visible progress.
 return jsonb_build_object('detail',jsonb_build_object('requestId',v_request.id,'followupId',v_followup,'assigneePersonId',v_assignee.id));
end;
$$;

-- vitally_private.act_approve_review, from 052_season_settings.sql.
create or replace function vitally_private.act_approve_review(p_member public.memberships,p_case public.cases,p_person public.people,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_review public.reviews;
 v_q jsonb=p_payload->'questionnaire'; -- 033
 v_went_over boolean=(p_payload->'questionnaire'->>'wentOver')::boolean; -- 033
 v_in_person boolean=p_payload->'questionnaire'->>'signMethod'='in_person'; -- 033
 v_same_day boolean=coalesce(p_case.answers->>'service'='same_day',false); -- 033
 v_appointment timestamp=vitally_private.payload_minute(p_payload->'questionnaire','signAppointmentAt'); -- 033
 v_assignee public.people; -- 033
 v_plan text; -- 033
begin
 if p_case.stage<>'reviewing' then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
 perform vitally_private.require_case_reviewer(p_case,p_person);
 v_review=vitally_private.lock_active_review(p_case,p_person);
 perform vitally_private.check_taxslayer_date(p_case,vitally_private.payload_date(v_q,'completedOn')); -- 033
 if v_went_over then -- 033
  perform vitally_private.check_taxslayer_date(p_case,vitally_private.payload_date(v_q,'wentOverOn')); -- 033
 end if; -- 033
 -- D6: an appointment is required for an in-person signing that is not the same day, and absent otherwise.
 if (v_in_person and not v_same_day)<>(v_appointment is not null) then -- 033
  raise sqlstate 'VT007' using message='VALIDATION'; -- 033
 end if; -- 033
 insert into public.reviewer_questionnaires(workspace_id,case_id,review_id,answered_by_person_id,completed_on,pa_forgiveness,went_over,went_over_on,went_over_how,sign_method,sign_appointment_at,exit_form,remarks) -- 033
 values(p_case.workspace_id,p_case.id,v_review.id,p_person.id,vitally_private.payload_date(v_q,'completedOn'),v_q->>'paForgiveness',v_went_over, -- 033
  vitally_private.payload_date(v_q,'wentOverOn'),v_q->>'wentOverHow',v_q->>'signMethod',v_appointment,v_q->'exitForm',btrim(v_q->>'remarks')); -- 033
 if not v_went_over then -- 033
  -- D5: the office takes the conversation over. The assignee is the workspace's
  -- configured follow-up person, found as act_escalate_contact (004) finds them.
  select p.* into v_assignee from public.people p -- 033
   join public.workspaces w on w.id=p.workspace_id and w.default_followup_person_id=p.id -- 033
   where w.id=p_case.workspace_id; -- 033
  perform vitally_private.lock_roster_entry(p_case.workspace_id,v_assignee.id); -- 066
  if v_assignee.id is null or not vitally_private.can_be_default_followup(p_case.workspace_id,v_assignee.id) then -- 052, 066
   raise sqlstate 'VT007' using message='VALIDATION'; -- 033
  end if; -- 033
  insert into public.admin_followups(workspace_id,case_id,request_id,purpose,assignee_person_id,reason,created_by_person_id) -- 033
  values(p_case.workspace_id,p_case.id,null,'go_over_return',v_assignee.id,'Go over the return with the client: the reviewer did not.',p_person.id); -- 033
 end if; -- 033
 -- D10: the contact step is settled at approval, never left pending.
 update public.reviews set status='approved',decided_at=now(),client_contact_status='completed', -- 033
  client_contacted_at=now(),client_contact_outcome=case when v_went_over then 'reached' else null end -- 033
  where id=v_review.id;
 -- D11: the plan the client reads, in the design's order.
 v_plan=case when not v_went_over then 'go_over_first' when not v_in_person then 'portal' -- 033
  when v_same_day then 'same_day' else 'appointment' end; -- 033
 -- The approving reviewer stays on the case: the contact task is theirs.
 update public.cases set stage='review_approved',signing_plan=v_plan, -- 033
  signing_appointment_at=case when v_plan='appointment' then v_appointment else null end where id=p_case.id; -- 033
 return jsonb_build_object('detail',jsonb_build_object('reviewId',v_review.id,'preparationVersion',v_review.preparation_version),
  'message','Your return has been checked by the reviewer. A volunteer will contact you soon to sign and file.');
end;
$$;

-- vitally_private.act_close_case, from 052_season_settings.sql.
create or replace function vitally_private.act_close_case(p_member public.memberships,p_case public.cases,p_person public.people,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_assignee public.people;
 v_before_filing boolean:=p_case.stage in ('review_approved','ready_to_efile') -- 036
  or (p_case.stage='on_hold' and p_case.hold_origin='review_approved'); -- 036
begin
 if not (p_case.stage in ('received','screening','preparation_ready','preparing','review_ready','reviewing','corrections_required','rejected','awaiting_documents','on_hold') -- 036
   or (p_case.stage in ('review_approved','ready_to_efile') and p_payload->>'reason'='withdrawn') -- 036
   or (p_case.stage='draft' and p_case.owner_user_id is null)) then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
 -- Any close before filing (a withdrawal at Ready to exit or Ready to e-file, or any
 -- reason from a signing hold) leaves a reviewed, untransmitted return, so the office
 -- is told to make sure it is not transmitted (same assignee rule as act_withdraw). -- 036
 if v_before_filing then -- 036
  select p.* into v_assignee from public.people p -- 036
   join public.workspaces w on w.id=p.workspace_id and w.default_followup_person_id=p.id -- 036
   where w.id=p_case.workspace_id; -- 036
  perform vitally_private.lock_roster_entry(p_case.workspace_id,v_assignee.id); -- 066
  if v_assignee.id is null or not vitally_private.can_be_default_followup(p_case.workspace_id,v_assignee.id) then -- 052, 066
   raise sqlstate 'VT007' using message='VALIDATION'; -- 036
  end if; -- 036
 end if; -- 036
 perform vitally_private.close_case_steps(p_case,p_payload->>'reason'); -- 036
 if v_assignee.id is not null then -- 036
  insert into public.admin_followups(workspace_id,case_id,request_id,purpose,assignee_person_id,reason,created_by_person_id) -- 036
  values(p_case.workspace_id,p_case.id,null,'withdrawal_notice',v_assignee.id, -- 036
   case when p_payload->>'reason'='withdrawn' -- 036
    then 'The client withdrew; make sure the return is not transmitted in TaxSlayer.' -- 036
    when vitally_private.return_outcome(p_case.federal_method,p_case.federal_result)<>'not_filed' -- 048
     or vitally_private.return_outcome(p_case.state_method,p_case.state_result)<>'not_filed' -- 048
    then 'The case was closed after a return was filed; make sure the rejected return is not transmitted again in TaxSlayer.' -- 048
    else 'The case was closed before filing; make sure the return is not transmitted in TaxSlayer.' end, -- 036
   v_assignee.id); -- 036
 end if; -- 036
 -- The reason and note are staff context: case_events is staff-only, and the client
 -- message says plainly that an office decision, not a filing, has changed.
 return jsonb_build_object('detail',jsonb_build_object('reason',p_payload->>'reason') -- 036
   ||case when p_payload ? 'note' then jsonb_build_object('note',p_payload->>'note') else '{}'::jsonb end, -- 036
  'message',vitally_private.closed_line(p_payload->>'reason',p_case.federal_method,p_case.federal_result,p_case.state_method,p_case.state_result)); -- 048
end;
$$;

-- vitally_private.act_withdraw, from 052_season_settings.sql.
create or replace function vitally_private.act_withdraw(p_member public.memberships,p_case public.cases,p_person public.people,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_assignee public.people;
begin
 if not (p_case.stage in ('received','screening','awaiting_documents','preparation_ready','preparing','corrections_required','review_ready','reviewing')
   or (p_case.stage='on_hold' and p_case.hold_origin='awaiting_documents')) then
  raise sqlstate 'VT004' using message='INVALID_TRANSITION';
 end if;
 if p_case.stage in ('preparing','corrections_required','reviewing')
   and (p_case.preparer_id is not null or p_case.reviewer_id is not null) then
  select p.* into v_assignee from public.people p
   join public.workspaces w on w.id=p.workspace_id and w.default_followup_person_id=p.id
   where w.id=p_case.workspace_id;
  perform vitally_private.lock_roster_entry(p_case.workspace_id,v_assignee.id); -- 066
  if v_assignee.id is null or not vitally_private.can_be_default_followup(p_case.workspace_id,v_assignee.id) then -- 052, 066
   raise sqlstate 'VT007' using message='VALIDATION';
  end if;
 end if;
 perform vitally_private.close_case_steps(p_case,'withdrawn');
 if v_assignee.id is not null then
  insert into public.admin_followups(workspace_id,case_id,request_id,purpose,assignee_person_id,reason,created_by_person_id)
  values(p_case.workspace_id,p_case.id,null,'withdrawal_notice',v_assignee.id,'The client withdrew the application: tell the volunteer to stop work.',v_assignee.id);
 end if;
 return jsonb_build_object('detail','{}'::jsonb,
  'message','You withdrew your application. Your return was not filed.');
end;
$$;

-- ---------------------------------------------------------------------------
-- §5. Setting the default follow-up person (tools/admin/workspace-setup.mjs).

-- vitally_private.set_default_followup, from 052_season_settings.sql.
create or replace function vitally_private.set_default_followup(p_workspace_id uuid,p_person_key text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_person public.people;
begin
 if p_workspace_id is null or p_person_key is null then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_workspace_id::text,0));
 select * into v_person from public.people where workspace_id=p_workspace_id and person_key=p_person_key;
 perform vitally_private.lock_roster_entry(p_workspace_id,v_person.id); -- 066
 if v_person.id is null or not vitally_private.can_be_default_followup(p_workspace_id,v_person.id) then -- 052, 066
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 update public.workspaces set default_followup_person_id=v_person.id where id=p_workspace_id;
 return v_person.id;
end;
$$;
revoke all on function vitally_private.set_default_followup(uuid,text) from public,anon,authenticated,service_role;
