export const REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const REFERENCE_PATTERN = /^VT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

export const STAGES = Object.freeze([
  "draft",
  "received",
  "screening",
  "awaiting_documents",
  "preparation_ready",
  "preparing",
  "review_ready",
  "reviewing",
  "corrections_required",
  "review_approved",
  "on_hold",
  "ready_to_efile",
  "efiled",
  "rejected",
  "accepted",
  "closed",
]);

// Why a case closed (migration 036), in the order the close dialog offers them.
export const CLOSING_REASONS = Object.freeze([
  "out_of_scope",
  "no_need_to_file",
  "duplicate",
  "dismissed",
  "withdrawn",
  "other",
]);

export const CASE_ACTIONS = Object.freeze([
  "SAVE_ANSWERS",
  "SUBMIT",
  "START_SCREENING",
  // VERIFY_INTAKE carries { checks }: phone, documents and in_scope, all true,
  // plus identity when the case is an online one.
  "VERIFY_INTAKE",
  "CLAIM_PREPARATION",
  "REQUEST_DOCUMENT",
  "RESPOND_DOCUMENT",
  "RECORD_DOCUMENT_RESPONSE",
  "VERIFY_DOCUMENT",
  "ESCALATE_CONTACT",
  // RECORD_CONTACT left the browser with the contact log (change
  // add-contact-log, design D12); the database refuses new requests.
  "RESOLVE_FOLLOWUP",
  "SUBMIT_REVIEW",
  "CLAIM_REVIEW",
  "REQUEST_CORRECTIONS",
  "RESUBMIT_REVIEW",
  "APPROVE_REVIEW",
  "RECORD_REVIEW_CONTACT",
  "MARK_READY_TO_EFILE",
  "MARK_EFILED",
  // Change add-post-efiling-stages (migration 035). MARK_EFILED carries
  // { confirmed, methods: { federal?, state? } } (each 'efile' or 'paper');
  // RECORD_FILING_RESULT carries { confirmed, results: { federal?, state? },
  // fixNote? } with each result { result, date, code? }.
  "RECORD_FILING_RESULT",
  // Migration 054: { confirmed, exitForm?, remarks? }. The old { confirmed }
  // payload is unchanged. exitForm and remarks, when present, are stored in
  // return_to_signing_exit_forms (remarks 1-2000 trimmed, exitForm as
  // check_exit_form allows).
  "RETURN_TO_SIGNING",
  "REMIND",
  // Change add-hold-and-closing (migration 036). REQUEST_DOCUMENTS_AT_INTAKE
  // carries { requests: [{ title, message }] } (1-5); PUT_ON_HOLD carries
  // { confirmed, note? }; RESUME_FROM_HOLD and WITHDRAW carry { confirmed };
  // CLOSE_CASE carries { confirmed, reason, note? } (note required for 'other').
  "REQUEST_DOCUMENTS_AT_INTAKE",
  "PUT_ON_HOLD",
  "RESUME_FROM_HOLD",
  "WITHDRAW",
  "CLOSE_CASE",
  // Part 4a (migration 013). No screen offers them until 4b and 4c.
  "UPDATE_CONTACT",
  "RECORD_MATERIALS",
  // Part 4b2 (migration 017): the document cards. The controller builds them.
  "SET_DOCUMENT_CARD",
  "SET_DOCUMENT_GROUP",
  // Change add-preparer-13614c-fields (migration 039): the 13614-C shaded
  // section. It carries exactly { fields, basedOnVersion }; the controller
  // builds it from an uploaded copy, not a form.
  "SAVE_PREPARER_FIELDS",
  // Change add-volunteer-workload (migration 046): an admin puts a volunteer
  // on a case. ASSIGN_CASE carries exactly { slot: 'preparer'|'reviewer', personId,
  // expectedHolderId: uuid|null }.
  "ASSIGN_CASE",
]);

// Where a shaded-section download or upload failure is said: beside the
// upload control on the case page (`error.place`). One name, shared by the
// controller that records it and the page that draws it.
export const SHADED_UPLOAD = "shaded-upload";
// Where an editor that couldn't be opened is said: in the shaded panel, with
// Try again (which opens it again) and Dismiss (design D7, screen-states).
export const SHADED_EDITOR = "shaded-editor";

// Assistance is its own workflow with its own RPC, so its controls carry their
// own attribute and are validated against this vocabulary — never translated
// into a case action. Shared, so the controller and the wiring layer cannot
// hold two different ideas of what an assistance control may say.
export const ASSISTANCE_ACTIONS = Object.freeze(["CLAIM", "RESOLVE"]);

export const ERROR_CODES = Object.freeze([
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "INVALID_TRANSITION",
  "SELF_REVIEW",
  "INELIGIBLE",
  "VALIDATION",
  "NOT_CLEARED",
  "PAUSED",
  "OFFLINE",
  "SERVER_ERROR",
]);

export const SQLSTATE_ERROR_CODES = Object.freeze({
  VT001: "FORBIDDEN",
  VT002: "NOT_FOUND",
  VT003: "CONFLICT",
  VT004: "INVALID_TRANSITION",
  VT005: "SELF_REVIEW",
  VT006: "INELIGIBLE",
  VT007: "VALIDATION",
  VT009: "NOT_CLEARED",
  VT010: "PAUSED",
});

// True for a staff account only: the principal that gets the staff screens.
// An account with no staff or applicant access gets `noAccessScreen` and nothing else.
export const isStaffWindow = (principal) => principal?.access === "staff";

// The two sides of the staff window (OpenSpec change add-workspace-switch).
// A person with capabilities on both sides gets an Office / Cases switch.
export const OFFICE_CAPABILITIES = Object.freeze(["admin", "followup", "assist", "receive_documents"]);
export const CASES_CAPABILITIES = Object.freeze(["prepare", "review"]);

const hasAny = (person, set) =>
  Array.isArray(person?.capabilities) && person.capabilities.some((c) => set.includes(c));
export const hasOfficeSide = (person) => hasAny(person, OFFICE_CAPABILITIES);
export const hasCasesSide = (person) => hasAny(person, CASES_CAPABILITIES);

export const hasWorkspaceSwitch = (principal, person) =>
  isStaffWindow(principal) && hasOfficeSide(person) && hasCasesSide(person);

// "office" or "cases". With the switch, the preferred side wins (default
// office). With one side, that side. With neither, or no person yet, "cases":
// today's work board.
export const workspaceSide = (principal, person, preferred) => {
  const office = hasOfficeSide(person);
  const cases = hasCasesSide(person);
  if (office && cases) return preferred === "cases" ? "cases" : "office";
  return office ? "office" : "cases";
};

// Principal: { userId, workspaceId, access: 'applicant'|'staff',
//              email, personId, personName }
//   personId and personName are the staff member's own roster person, linked
//   through their account; null for an applicant.
//   A staff window is a staff account's alone.
// Person: { id, name, capabilities: string[] }
// Case: { id, reference, workspaceId, ownerUserId, stage,
//         revision, preparationVersion, answers, intakeVerified,
//         preparerId, reviewerId, season, clientNumber, intakeVersion,
//         intakeVisited, contact, documentCards, requests, documents, history }
//   intakeVersion: 2. contact: the case_contacts row as
//   { phone, spousePhone, bestContactTime, bestContactNote }, or null when
//   there is none. A list entry carries only the
//   scalars, intakeVersion and intakeVisited (sub-step ids, [] when none)
//   included, and no contact. A staff list entry also carries six
//   summaries: participants, openFollowups, followupAssigneeIds,
//   openRequests, phone and reviewContactStatus (the latest approved
//   review's client_contact_status: 'pending', 'completed', or null when no
//   review has been approved). A list entry's goOverOpen is true while a
//   go_over_return follow-up is open (D13). Its openWithdrawalNotices counts
//   the open withdrawal_notice follow-ups; withdrawalNoticeReason is the first one's stored text. documentCards: the case_document_cards rows as
//   [{ slotId, status: 'later'|'none'|null, groupOverride: 'needed'|null,
//   changedAt }], for both principals.
// Staff case additionally includes participants, reviews, followups,
// internalHistory and materials: [{ item, receivedAt, recordedByPersonId }].
// Also returnToSigningExitForms: [{ id, caseId, enteredByPersonId, createdAt,
// exitForm, remarks }], oldest first, [] when none; absent from client
// records. These are never loaded by the applicant adapter.
// Action: { actionId, caseId, expectedRevision, type, payload }
//   SUBMIT_REVIEW and APPROVE_REVIEW payloads are { questionnaire };
//   RESUBMIT_REVIEW's is { questionnaire, resolution }.
//   Preparer questionnaire: { confirmedBy: client|spouse|other,
//   confirmedByName (only with other, 1-120 trimmed), confirmedMethod:
//   phone|in_person|text|email|video, shadedPartsCompleted: true,
//   stateForgivenessSet: true, readyForReviewOn: 'YYYY-MM-DD' }.
//   Reviewer questionnaire: { completedOn, paForgiveness: eligible|
//   not_eligible, wentOver: boolean, wentOverOn (only and required with
//   wentOver true), wentOverHow (only with true, optional: in_person|phone|
//   video|other), signMethod: portal|in_person, signAppointmentAt
//   ('YYYY-MM-DDTHH:MM' site wall time; only when in person and the service
//   is not same_day), exitForm, remarks (optional, 1-2000 trimmed) }.
//   exitForm: { federal: Group|null, state: Group|null, local: [Group +
//   type: NPT|BIRT|EET|SIT|PAIBWTR] } (all three keys always present).
//   Group: { method: efile|paper, result: refund|owe|none, amount: decimal
//   string 0-999999.99 (refund, owe), refundBy: direct_deposit|check
//   (refund), oweBy: direct_debit|mail_check (owe), debitOn: 'YYYY-MM-DD'
//   (direct_debit) }. No account or routing number is ever stored.
// Receipt: { actionId, caseId, reference, revision }
// AppError: Error with a code from ERROR_CODES (auth errors mapped separately).
// Controller state: {savedCase, draftAnswers, editBaseRevision,
//                    dirty, conflict, saveState, connection, ...navigation}
// There is no state.case alias.
