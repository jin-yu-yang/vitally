-- Issue #256, review of PR #306: three fixes to 062's season export.
--   1. An uncleared site coordinator is refused NOT_CLEARED (VT009), after
--      FORBIDDEN, like the case RPCs: since 045 an uncleared staff member
--      reads no case data, and the export is security definer.
--   2. Status history `detail` names people instead of giving their ids: a
--      top-level key `personId` or `…PersonId` (046's assign, 052's escalate,
--      and the case actions' preparer and reviewer) becomes `personName` or
--      `…PersonName`, holding that person's name (null when not found).
--   3. The season is read in the same statement as the rows, so the whole
--      answer is one snapshot, even with a Start next season in between.
-- `vitally_export_season` is copied from 062, with changed lines marked
-- `-- 064`. 063 belongs to another change (#308).

-- ---------------------------------------------------------------------------
-- §1. An event's detail with people by name (fix 2).

create function vitally_private.export_event_detail(p_workspace_id uuid,p_detail jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when p_detail is null or jsonb_typeof(p_detail)<>'object' then p_detail
  else coalesce((select jsonb_object_agg(
    case when d.key ~ '(^p|P)ersonId$' then regexp_replace(d.key,'Id$','Name') else d.key end,
    case when d.key ~ '(^p|P)ersonId$' then coalesce(to_jsonb(p.name),'null'::jsonb) else d.value end)
   from jsonb_each(p_detail) d
   left join public.people p on d.key ~ '(^p|P)ersonId$' and jsonb_typeof(d.value)='string'
    and p.workspace_id=p_workspace_id and p.id::text=(d.value#>>'{}')),'{}'::jsonb)
 end;
$$;
revoke all on function vitally_private.export_event_detail(uuid,jsonb) from public,anon,authenticated,service_role;

-- ---------------------------------------------------------------------------
-- §2. The export, replaced from 062.

create or replace function public.vitally_export_season()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_person public.people;
 v_workspace uuid;
 v_season smallint;
 v_answer jsonb;
 v_now timestamptz=now();
begin
 v_member=vitally_private.require_membership();
 v_person=vitally_private.acting_person(v_member);
 if v_member.access<>'staff' or v_person.id is null
  or not vitally_private.is_site_coordinator(v_member.workspace_id,v_person.id) then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 if not vitally_private.cleared(v_member.workspace_id,v_person.id) then -- 064
  raise sqlstate 'VT009' using message='NOT_CLEARED'; -- 064
 end if; -- 064
 v_workspace=v_member.workspace_id;
 with s as ( -- 064
  select w.current_season as season from public.workspaces w where w.id=v_workspace -- 064
 ), c as ( -- 064
  select k.* from public.cases k, s -- 064
  where k.workspace_id=v_workspace and k.season=s.season and k.client_number is not null -- 064
 )
 select jsonb_build_object(
  'season',(select s.season from s), -- 064
  'exportedAt',v_now,
  'exportedByName',v_person.name,
  'cases',coalesce((select jsonb_agg(jsonb_build_object(
    'id',c.id,'clientNumber',c.client_number,'reference',c.reference,'origin',c.origin,
    'stage',c.stage,'closingReason',c.closing_reason,
    'submittedAt',(select min(e.created_at) from public.case_events e
      where e.workspace_id=c.workspace_id and e.case_id=c.id and e.action='SUBMIT'),
    'preparerName',pp.name,'reviewerName',rp.name,
    'intakeVersion',c.intake_version,'answers',c.answers) order by c.client_number,c.id)
   from c
   left join public.people pp on pp.workspace_id=c.workspace_id and pp.id=c.preparer_id
   left join public.people rp on rp.workspace_id=c.workspace_id and rp.id=c.reviewer_id),'[]'::jsonb),
  'events',coalesce((select jsonb_agg(jsonb_build_object(
    'caseId',e.case_id,'createdAt',e.created_at,'action',e.action,'actorName',p.name,
    'detail',vitally_private.export_event_detail(v_workspace,e.detail)) -- 064
    order by e.created_at,e.id)
   from public.case_events e join c on c.id=e.case_id
   left join public.people p on p.workspace_id=e.workspace_id and p.id=e.actor_person_id
   where e.workspace_id=v_workspace),'[]'::jsonb),
  'clientEvents',coalesce((select jsonb_agg(jsonb_build_object(
    'caseId',e.case_id,'createdAt',e.created_at,'message',e.message) order by e.created_at,e.id)
   from public.client_events e join c on c.id=e.case_id
   where e.workspace_id=v_workspace),'[]'::jsonb),
  'documentRequests',coalesce((select jsonb_agg(jsonb_build_object(
    'caseId',d.case_id,'createdAt',d.created_at,'title',d.title,'message',d.message,
    'status',d.status,'requestedByName',p.name) order by d.created_at,d.id)
   from public.document_requests d join c on c.id=d.case_id
   left join public.people p on p.workspace_id=d.workspace_id and p.id=d.requested_by_person_id
   where d.workspace_id=v_workspace),'[]'::jsonb),
  'followups',coalesce((select jsonb_agg(jsonb_build_object(
    'caseId',a.case_id,'reason',a.reason,'assigneeName',p.name,'status',a.status,
    'resolutionOutcome',a.resolution_outcome,'resolutionNote',a.resolution_note,
    'createdAt',a.created_at,'resolvedAt',a.resolved_at) order by a.created_at,a.id)
   from public.admin_followups a join c on c.id=a.case_id
   left join public.people p on p.workspace_id=a.workspace_id and p.id=a.assignee_person_id
   where a.workspace_id=v_workspace),'[]'::jsonb),
  'contactLog',coalesce((select jsonb_agg(jsonb_build_object(
    'caseId',l.case_id,'contactedAt',l.contacted_at,'direction',l.direction,'withWhom',l.with_whom,
    'otherName',l.other_name,'method',l.method,'purpose',l.purpose,'outcome',l.outcome,
    'note',l.note,'loggedByName',p.name) order by l.contacted_at,l.id)
   from public.contact_log l join c on c.id=l.case_id
   left join public.people p on p.workspace_id=l.workspace_id and p.id=l.logged_by_person_id
   where l.workspace_id=v_workspace),'[]'::jsonb),
  'contactAttempts',coalesce((select jsonb_agg(jsonb_build_object(
    'caseId',t.case_id,'createdAt',t.created_at,'outcome',t.outcome,'note',t.note,'actorName',p.name)
    order by t.created_at,t.id)
   from public.contact_attempts t join c on c.id=t.case_id
   left join public.people p on p.workspace_id=t.workspace_id and p.id=t.actor_person_id
   where t.workspace_id=v_workspace),'[]'::jsonb),
  'helpRequests',coalesce((select jsonb_agg(jsonb_build_object(
    'caseId',h.case_id,'title',h.title,'status',h.status,'assigneeName',p.name,
    'language',h.language,'contactPreference',h.contact_preference,
    'resolutionNote',h.resolution_note,'createdAt',h.created_at) order by h.created_at,h.id)
   from public.assistance_items h
   left join public.people p on p.workspace_id=h.workspace_id and p.id=h.assignee_person_id
   where h.workspace_id=v_workspace
    and (h.case_id is null or exists(select 1 from c where c.id=h.case_id))),'[]'::jsonb)
 ) into v_answer;
 v_season=(v_answer->>'season')::smallint; -- 064
 insert into public.season_exports(workspace_id,season,exported_by_person_id,exported_at,row_counts)
 values(v_workspace,v_season,v_person.id,v_now,jsonb_build_object(
  'cases.csv',jsonb_array_length(v_answer->'cases'),
  'status-history.csv',jsonb_array_length(v_answer->'events'),
  'messages.csv',jsonb_array_length(v_answer->'documentRequests')+jsonb_array_length(v_answer->'clientEvents'),
  'follow-ups.csv',jsonb_array_length(v_answer->'followups'),
  'call-log.csv',jsonb_array_length(v_answer->'contactLog')+jsonb_array_length(v_answer->'contactAttempts'),
  'help-requests.csv',jsonb_array_length(v_answer->'helpRequests')));
 return v_answer;
end;
$$;
revoke all on function public.vitally_export_season() from public,anon,authenticated,service_role;
grant execute on function public.vitally_export_season() to authenticated;
