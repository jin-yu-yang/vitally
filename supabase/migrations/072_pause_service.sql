-- 072: pause service (OpenSpec change add-pause-service, design D1-D5, D7, D11).
--
-- A site coordinator can pause ViTally for their workspace. While it is
-- paused, every RPC a member calls and every read of a gated table is refused
-- with PAUSED (VT010), until a site coordinator resumes it.
--   §1 the pause column on workspaces;
--   §2 the pause record, public.service_pauses;
--   §3 the action gate: require_membership_ungated (003's require_membership),
--      require_open, and the two membership helpers and vitally_create_case
--      re-created to call it;
--   §4 the read gate: vitally_policy.workspace_open and one restrictive
--      paused_gate SELECT policy per gated table;
--   §5 vitally_service_state, vitally_pause_service, vitally_resume_service and
--      vitally_private.break_glass_resume;
--   §6 the first sign-in (047's account_signed_in) accepts no client
--      invitation while the workspace is paused.
--
-- Lock order (D4): the pause key, hashtextextended('pause:'||workspace,0),
-- always before the season lock, hashtextextended(workspace,0). require_open
-- takes it shared; pause and resume take it exclusive and never take the
-- season lock. workspace_open takes no lock, so reads never wait for a pause.

-- ---------------------------------------------------------------------------
-- §1. The pause column: set while paused, null otherwise. Who paused is kept
-- only on the pause record (§2): the workspaces row goes to every member,
-- clients included, over Realtime, and carries nobody's id (Ruling R7).

alter table public.workspaces
 add column paused_at timestamptz;

-- ---------------------------------------------------------------------------
-- §2. The pause record: one row per pause, closed when it is resumed. At most
-- one open pause per workspace. No client reads or writes it.

create table public.service_pauses (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 paused_by_person_id uuid not null,
 paused_at timestamptz not null default now(),
 resumed_by_person_id uuid,
 resumed_at timestamptz,
 resumed_by_break_glass boolean not null default false
);
create unique index service_pauses_one_open on public.service_pauses(workspace_id) where resumed_at is null;
alter table public.service_pauses enable row level security;
revoke all on public.service_pauses from public,anon,authenticated,service_role;

-- ---------------------------------------------------------------------------
-- §3. The action gate (D1, D4).

-- 003's require_membership, unchanged under a new name: the caller's one
-- active membership, with no pause check. Only the pause, resume and state
-- RPCs use it directly (D5).
create function vitally_private.require_membership_ungated() returns public.memberships
language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_user uuid=auth.uid();
begin
 if v_user is null then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 select * into v_member from public.memberships where user_id=v_user and active for share;
 if not found then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 return v_member;
end;
$$;

-- PAUSED (VT010) when the workspace is paused. The shared pause key first, so
-- a pause waits for every gated call in flight, and a call that arrives during
-- a pause waits for it and then reads the committed paused_at.
create function vitally_private.require_open(p_workspace uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_paused_at timestamptz;
begin
 perform pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended('pause:'||p_workspace::text,0));
 select paused_at into v_paused_at from public.workspaces where id=p_workspace;
 if v_paused_at is not null then
  raise sqlstate 'VT010' using message='PAUSED';
 end if;
end;
$$;

-- From 003 (require_membership); the gate is added before the return (072).
create or replace function vitally_private.require_membership() returns public.memberships
language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_user uuid=auth.uid();
begin
 if v_user is null then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 select * into v_member from public.memberships where user_id=v_user and active for share;
 if not found then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 perform vitally_private.require_open(v_member.workspace_id); -- 072
 return v_member;
end;
$$;

-- From 065 (require_membership_under_workspace_lock); the gate is added after
-- the unlocked read that finds the workspace and before the season lock, so
-- the pause key comes first (072).
create or replace function vitally_private.require_membership_under_workspace_lock() returns public.memberships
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
 perform vitally_private.require_open(v_workspace); -- 072
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_workspace::text,0));
 select * into v_member from public.memberships where user_id=v_user and active and workspace_id=v_workspace for share;
 if not found then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 return v_member;
end;
$$;

-- From 045 (vitally_create_case), which reads its membership inline; the gate
-- is added right after the membership check (072).
create or replace function public.vitally_create_case(p_action_id uuid,p_mode text,p_answers jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_user uuid=auth.uid();
 v_digest text;
 v_receipt public.action_receipts;
 v_case uuid;
 v_reference text;
 v_result jsonb;
 v_random bytea;
 v_constraint text;
 v_owner uuid;
begin
 select * into v_member from public.memberships where user_id=v_user and active for share;
 if v_user is null or not found then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 perform vitally_private.require_open(v_member.workspace_id); -- 072
 v_person=vitally_private.acting_person(v_member);
 perform vitally_private.require_cleared(v_member);
 if p_mode='client' then
  if v_member.access<>'applicant' or v_person.id is not null then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
  v_owner=v_user;
 elsif p_mode='assisted' then
  if v_member.access<>'staff' then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
  if not ('admin'=any(v_person.capabilities)) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 else raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 if p_action_id is null or p_answers is null or jsonb_typeof(p_answers)<>'object' then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 if p_answers<>'{}'::jsonb then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 v_digest=encode(extensions.digest(jsonb_build_object('operation','CREATE_CASE','mode',p_mode,'personId',v_person.id,'answers',p_answers)::text,'sha256'),'hex');
 insert into public.action_receipts(workspace_id,actor_user_id,action_id,operation,request_digest,actor_person_id)
 values(v_member.workspace_id,v_user,p_action_id,'CREATE_CASE',v_digest,v_person.id) on conflict(workspace_id,actor_user_id,action_id) do nothing;
 select * into v_receipt from public.action_receipts where workspace_id=v_member.workspace_id and actor_user_id=v_user and action_id=p_action_id for update;
 if v_receipt.operation<>'CREATE_CASE' or v_receipt.request_digest<>v_digest then
  raise sqlstate 'VT007' using message='VALIDATION';
 end if;
 if v_receipt.receipt is not null then return v_receipt.receipt;
 end if;
 loop
  v_random=extensions.gen_random_bytes(8);v_reference='VT-';
  for i in 0..7 loop
   if i=4 then v_reference=v_reference||'-';
 end if;
   v_reference=v_reference||substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',get_byte(v_random,i)%32+1,1);
  end loop;
  begin
   insert into public.cases(reference,workspace_id,owner_user_id,origin,created_by_user_id,created_by_person_id,answers)
   values(v_reference,v_member.workspace_id,v_owner,p_mode,v_user,v_person.id,p_answers) returning id into v_case;
   exit;
  exception when unique_violation then
   get stacked diagnostics v_constraint=constraint_name;
   if v_constraint<>'cases_reference_key' then raise;
 end if;
  end;
 end loop;
 v_result=jsonb_build_object('actionId',p_action_id,'caseId',v_case,'reference',v_reference,'revision',1);
 update public.action_receipts set target_id=v_case,target_reference=v_reference,receipt=v_result where id=v_receipt.id;
 return v_result;
end;
$$;
revoke all on function public.vitally_create_case(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vitally_create_case(uuid,text,jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- §4. The read gate (D2). One restrictive SELECT policy per gated table,
-- ANDed with the table's permissive policies, which stay as they are.
--
-- workspace_open lives in vitally_policy, beside the other policy helpers,
-- because a policy expression runs with the querying role's privileges:
-- authenticated has USAGE on vitally_policy and none on vitally_private.
-- It takes no lock. It raises PAUSED only for a row of the caller's own
-- active workspace while that workspace is paused, and is true for any other
-- row: Postgres may check it before the permissive policies, so a row of
-- another workspace (which those policies hide anyway) must not fail a read
-- in an open workspace. A read that meets no row of the paused workspace
-- returns no rows and no error.
create function vitally_policy.workspace_open(p_workspace uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
 if exists(
  select 1 from public.memberships m
   join public.workspaces w on w.id=m.workspace_id
   where m.user_id=(select auth.uid()) and m.active and m.workspace_id=p_workspace and w.paused_at is not null
 ) then
  raise sqlstate 'VT010' using message='PAUSED';
 end if;
 return true;
end;
$$;
revoke all on function vitally_policy.workspace_open(uuid) from public,anon,authenticated,service_role;
grant execute on function vitally_policy.workspace_open(uuid) to authenticated;

-- Every table with a SELECT grant to authenticated in 001-071, except
-- workspaces and memberships, which stay readable while paused (D5).
do $$
declare v_table text;
begin
 foreach v_table in array array[
  'accounts','admin_followups','assistance_items','case_contacts',
  'case_document_cards','case_events','case_label_links','case_labels',
  'case_materials','cases','certificates','check_ins',
  'client_events','contact_attempts','contact_log','contact_log_versions',
  'document_requests','documents','filing_attempts','filing_notes',
  'filing_returns','people','posted_updates','preparation_participants',
  'preparer_questionnaires','preparer_shaded_fields','return_to_signing_exit_forms','reviewer_questionnaires',
  'reviews','roster_entries','schedule_settings','shifts',
  'volunteer_profiles'
 ] loop
  execute format(
   'create policy paused_gate on public.%I as restrictive for select to authenticated using (vitally_policy.workspace_open(workspace_id))',
   v_table);
 end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- §5. Pause, resume, the service state and break-glass (D4, D5, D7, D11).
--
-- None of them goes through the gate: pause must not take the shared pause
-- key (two pauses would deadlock upgrading it), and state and resume must
-- answer while paused. Pause and resume take the exclusive pause key and never
-- the season lock. They take it before their membership row lock: they first
-- find the workspace and check the site coordinator without locking (as 065's
-- helper does), then take the key, then lock the membership and check again.
-- A call through the gate takes the shared key before any FOR UPDATE on a
-- membership (Deactivate, Start next season); require_membership() holds only
-- the caller's own row FOR SHARE before it. So it never waits on a pause that
-- holds a membership it needs.

-- The state of the member's workspace: {paused, pausedAt, pausedByName,
-- canResume, access}. canResume is the site coordinator flag (as
-- vitally_start_next_season decides it: staff, with a person, and
-- is_site_coordinator). The name is people.name, as the roster shows it, of
-- the person on the workspace's open pause record. A client (access
-- 'applicant') gets null for both pausedAt and pausedByName: their paused
-- screen shows neither, and nothing about the pauser reaches clients (R7).
create function vitally_private.service_state(p_member public.memberships) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_workspace public.workspaces;
 v_person_id uuid;
 v_name text;
begin
 select * into v_workspace from public.workspaces where id=p_member.workspace_id;
 if p_member.access='staff' then
  select id into v_person_id from public.people
   where workspace_id=p_member.workspace_id and user_id=p_member.user_id;
 end if;
 if v_workspace.paused_at is not null and p_member.access='staff' then
  select p.name into v_name from public.service_pauses s
   join public.people p on p.workspace_id=s.workspace_id and p.id=s.paused_by_person_id
   where s.workspace_id=v_workspace.id and s.resumed_at is null;
 end if;
 return jsonb_build_object(
  'paused',v_workspace.paused_at is not null,
  'pausedAt',case when p_member.access='staff' then v_workspace.paused_at end,
  'pausedByName',v_name,
  'canResume',v_person_id is not null
   and vitally_private.is_site_coordinator(p_member.workspace_id,v_person_id),
  'access',p_member.access);
end;
$$;

-- The caller's membership, when they are an active site
-- coordinator of their workspace; FORBIDDEN otherwise.
create function vitally_private.require_site_coordinator_for_pause() returns public.memberships
language plpgsql security definer set search_path='' as $$
declare v_user uuid=auth.uid();
 v_workspace uuid;
 v_access text;
 v_person_id uuid;
 v_member public.memberships;
begin
 if v_user is null then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 select workspace_id,access into v_workspace,v_access from public.memberships where user_id=v_user and active;
 if not found or v_access<>'staff' then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 select id into v_person_id from public.people where workspace_id=v_workspace and user_id=v_user;
 if v_person_id is null or not vitally_private.is_site_coordinator(v_workspace,v_person_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pause:'||v_workspace::text,0));
 v_member=vitally_private.require_membership_ungated();
 if v_member.workspace_id<>v_workspace or v_member.access<>'staff'
  or not vitally_private.is_site_coordinator(v_workspace,v_person_id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 return v_member;
end;
$$;

create function public.vitally_service_state() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 return vitally_private.service_state(vitally_private.require_membership_ungated());
end;
$$;
revoke all on function public.vitally_service_state() from public,anon,authenticated,service_role;
grant execute on function public.vitally_service_state() to authenticated;

-- Pauses the caller's workspace. Already paused: the state, unchanged.
create function public.vitally_pause_service() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person_id uuid;
 v_now timestamptz=now();
begin
 v_member=vitally_private.require_site_coordinator_for_pause();
 select id into v_person_id from public.people where workspace_id=v_member.workspace_id and user_id=v_member.user_id;
 -- Under the pause key, so a pause that committed while this one waited is seen.
 if not exists(select 1 from public.workspaces where id=v_member.workspace_id and paused_at is not null) then
  update public.workspaces set paused_at=v_now where id=v_member.workspace_id;
  insert into public.service_pauses(workspace_id,paused_by_person_id,paused_at)
  values(v_member.workspace_id,v_person_id,v_now);
 end if;
 return vitally_private.service_state(v_member);
end;
$$;
revoke all on function public.vitally_pause_service() from public,anon,authenticated,service_role;
grant execute on function public.vitally_pause_service() to authenticated;

-- Resumes the caller's workspace and closes its open record. Not paused: the
-- state, unchanged.
create function public.vitally_resume_service() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person_id uuid;
begin
 v_member=vitally_private.require_site_coordinator_for_pause();
 select id into v_person_id from public.people where workspace_id=v_member.workspace_id and user_id=v_member.user_id;
 if exists(select 1 from public.workspaces where id=v_member.workspace_id and paused_at is not null) then
  update public.workspaces set paused_at=null where id=v_member.workspace_id;
  update public.service_pauses set resumed_by_person_id=v_person_id,resumed_at=now()
   where workspace_id=v_member.workspace_id and resumed_at is null;
 end if;
 return vitally_private.service_state(v_member);
end;
$$;
revoke all on function public.vitally_resume_service() from public,anon,authenticated,service_role;
grant execute on function public.vitally_resume_service() to authenticated;

-- Break-glass (D11): the owner resumes a workspace from the dashboard's SQL
-- editor, with no person. Documented as
--   select vitally_private.break_glass_resume(id) from public.workspaces where paused_at is not null;
-- No grant: the revoke below leaves it to the owner.
create function vitally_private.break_glass_resume(p_workspace uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pause:'||p_workspace::text,0));
 update public.workspaces set paused_at=null where id=p_workspace and paused_at is not null;
 update public.service_pauses set resumed_at=now(),resumed_by_break_glass=true
  where workspace_id=p_workspace and resumed_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- §6. The first sign-in (D5). 047's trigger on auth.users accepts a client's
-- invitation at sign-in, before the window reads anything, so the gate never
-- sees it. A client who signs in for the first time while their workspace is
-- paused stays invited: they see only the paused screen, and their first read
-- after the resume (vitally_activate_client_account, gated) activates them.
-- It reads paused_at without the pause key: a sign-in that commits before a
-- pause is a sign-in before the pause. Copied from 047; changed lines marked.

create or replace function vitally_private.account_signed_in()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_workspace uuid;
begin
 if new.last_sign_in_at is not null and new.last_sign_in_at is distinct from old.last_sign_in_at then
  for v_workspace in select distinct a.workspace_id from public.accounts a
   where a.user_id=new.id and a.status='invited' and a.activated_at is null and a.expires_at<now() loop
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_workspace::text,0));
   perform vitally_private.expire_invitations(v_workspace);
  end loop;
  update public.accounts a set status='active',activated_at=new.last_sign_in_at,expires_at=null, -- 072
    revision=a.revision+1,updated_at=now() -- 072
   where a.user_id=new.id and a.status='invited' and a.person_id is null -- 072
    and not exists(select 1 from public.workspaces w where w.id=a.workspace_id and w.paused_at is not null); -- 072
 end if;
 return null;
end;
$$;

revoke all on all functions in schema vitally_private from public,anon,authenticated,service_role;
