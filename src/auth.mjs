import { createAppError } from "./errors.mjs";

// Email sign-in over Supabase Auth one-time codes. This module owns the login
// session and nothing else: no DOM, no data reads, no controller state. The
// Supabase client is injected (Ruling R33), so the same code runs against the
// real SDK in the browser and against a captured double in the unit tests.
//
// The rule this file exists to keep: **a code request tells the visitor
// nothing about who is on the roster.** Accepted, unknown address,
// rate-limited, provider failure, unknown future code and outright transport
// failure all resolve to one identical state, with one identical message and
// one identical cooldown that starts when the request leaves — not when the
// answer arrives, so response timing cannot separate two addresses either. The
// server's signup restriction and membership remain the real boundary; this is
// the browser half of it, and it does not claim to fix enumeration through the
// directly callable Auth API.

// The one thing every syntactically valid request says. It does not claim mail
// was sent, and it names no account, roster or provider.
export const NEUTRAL_SEND_MESSAGE =
  "If this address is eligible, check your inbox for a sign-in code.";

// Auth failures are mapped separately from database errors (contracts.mjs).
// These are the codes the login screen can see.
export const AUTH_ERROR_CODES = Object.freeze([
  "VALIDATION",
  "AUTH_INVALID_CODE",
  "AUTH_ERROR",
  "OFFLINE",
]);

// Sanitized diagnostic categories. A category word is all `onDiagnostic` ever
// receives: no address, code, token, request body or provider message.
export const SEND_DIAGNOSTIC_CATEGORIES = Object.freeze([
  "accepted",
  "unknown_identity",
  "rate_limited",
  "provider_unavailable",
  "transport",
  "unknown",
]);

// Classification is by `error.code` alone — never a regex over a message and
// never an HTTP status. Codes missing from this table are `unknown`, which is
// masked exactly like the rest, so an incomplete table cannot leak membership.
// The observed evidence behind each entry is recorded in
// `tests/fixtures/auth-send-outcomes.mjs`.
const SEND_CATEGORIES = Object.freeze({
  otp_disabled: "unknown_identity",
  over_email_send_rate_limit: "rate_limited",
  over_request_rate_limit: "rate_limited",
  email_provider_disabled: "provider_unavailable",
});

// A deliberately simple local shape check, the only rejection allowed before a
// request: one @, no spaces, and a dotted domain. It decides nothing about
// whether the address exists.
// The one spelling a resend cooldown is kept under: Auth treats an address's
// case as insignificant, so "Mei@Example.org" and "mei@example.org" share one.
export const normalizeEmail = (email) => String(email ?? "").trim().toLowerCase();

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const EMAIL_MAX_LENGTH = 254;

// supabase-js does **not** throw when an Auth request cannot reach the server:
// it returns an `AuthRetryableFetchError` in `{error}`. That error carries no
// database code, and neither does the `AuthSessionMissingError` of a visitor
// who is simply signed out — so the two have to be told apart by name before
// either reaches the shared mapper, or being offline and being signed out
// would give the same answer. Exported because the data adapter calls
// `client.auth.getUser()` and needs the same rule.
export const isAuthTransportError = (error) =>
  error?.name === "AuthRetryableFetchError" || error?.status === 0;

function authError(code, message, cause) {
  return Object.assign(new Error(message, { cause }), { code });
}

// A thrown Auth call never reached a database, so it carries no domain code:
// the one shared mapper turns it into OFFLINE, and this keeps the original
// error reachable on `.cause` rather than replacing it with a stub.
const transportError = (cause) =>
  authError("OFFLINE", createAppError(cause).message, cause);

export function createAuth(
  client,
  { clock = () => Date.now(), cooldownSeconds = 65, onDiagnostic } = {},
) {
  // When the most recent request for each address *left*. The cooldown is per
  // address, like the server's own minimum interval: correcting a mistyped
  // address must not wait out the typo's cooldown.
  const startedAt = new Map();

  const cooldownRemaining = (email) => {
    const at = startedAt.get(normalizeEmail(email));
    return at === undefined
      ? 0
      : Math.max(0, Math.ceil((at + cooldownSeconds * 1000 - clock()) / 1000));
  };

  const codeEntry = (retryAfterSeconds) => ({
    state: "code_entry",
    message: NEUTRAL_SEND_MESSAGE,
    retryAfterSeconds,
  });

  // A broken listener must not make one outcome reject while another resolves:
  // that difference alone would answer "is this address on the roster".
  const report = (category) => {
    try {
      onDiagnostic?.(category);
    } catch {
      // Observability is optional; neutrality is not.
    }
  };

  const category = (error) =>
    !error ? "accepted" : (SEND_CATEGORIES[error.code] ?? "unknown");

  async function sendCode(email) {
    const address = String(email ?? "").trim();
    if (address.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(address))
      throw authError(
        "VALIDATION",
        "Enter an email address, for example name@example.org.",
      );
    const remaining = cooldownRemaining(address);
    // Inside the address's cooldown nothing is sent at all, so a second click
    // cannot spend the server's quota or produce a different answer.
    if (remaining > 0) return codeEntry(remaining);
    // Recorded before awaiting: the cooldown measures the request, not the
    // answer, so a slow reply never shortens it.
    startedAt.set(normalizeEmail(address), clock());
    try {
      const { error } = await client.auth.signInWithOtp({
        email: address,
        options: { shouldCreateUser: false },
      });
      report(category(error));
    } catch {
      report("transport");
    }
    return codeEntry(cooldownSeconds);
  }

  // Verification is the opposite: a wrong or expired code is an explicit,
  // distinct failure. There is no fixed demo code and no bypass.
  async function verifyCode(email, code) {
    let result;
    try {
      result = await client.auth.verifyOtp({
        email: String(email ?? "").trim(),
        token: String(code ?? "").trim(),
        type: "email",
      });
    } catch (cause) {
      throw transportError(cause);
    }
    const error = result?.error;
    if (!error) return;
    // An unreachable Auth server is *returned* here, not thrown (see the note
    // on `isAuthTransportError` above). Without this the visitor would be told
    // their code was wrong, and a new one would fail the same way.
    if (isAuthTransportError(error)) throw transportError(error);
    if (error.code === "otp_expired")
      throw authError(
        "AUTH_INVALID_CODE",
        "That code is invalid or has expired. Request a new code.",
        error,
      );
    throw authError(
      "AUTH_ERROR",
      "Sign-in could not be completed. Please try again.",
      error,
    );
  }

  return {
    sendCode,
    verifyCode,
    cooldownRemaining,
    async getSession() {
      let result;
      try {
        result = await client.auth.getSession();
      } catch (cause) {
        throw transportError(cause);
      }
      // Refreshing a stale session is a network call. Failing it means the
      // demo cannot reach the server, not that the visitor is signed out, and
      // the two must not look alike at startup.
      if (isAuthTransportError(result?.error))
        throw transportError(result.error);
      return result?.data?.session ?? null;
    },
    async signOut() {
      await client.auth.signOut();
    },
    subscribe(handler) {
      const { data } = client.auth.onAuthStateChange((event, session) =>
        handler({ event, session }),
      );
      return () => data.subscription.unsubscribe();
    },
  };
}
