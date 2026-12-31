/**
 * `@asafarim/app-auth/server`: one installation's authentication, inside the app.
 *
 *   const auth = createAppAuth({ origin: "https://app.example", appName: "Example App", db: pool, secret, mailer });
 *   // app/api/auth/[...auth]/route.ts: export const { GET, POST } = routeHandlers(auth)   (./next)
 *   const user = await auth.userFromRequest(request);   // { id, email, fresh } | null
 *
 * Every step runs on the app's origin: the browser talks only to these handlers; the code e-mail goes out through the
 * app's own mailer; passkeys are created for the app's own host. No other service is involved.
 */
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { SmtpClient, type SmtpSecurity } from "./smtp.ts";

import { type AppAuthConfig, LOCALES, type Locale, type ResolvedConfig, resolveConfig } from "./config.ts";
import { type AccountPart, blockers, checkAccountConfig, eraseParts, exportParts } from "./account.ts";
export type { AccountConfig, AccountPart, Label } from "./account.ts";
import { TOKEN, hmac, randomToken, sameHex, sixDigitCode, tokenId } from "./crypto.ts";
import { changeCodeMessage, changedMessage, codeMessage, normalizeEmail } from "./email.ts";
import { clearCookie, clientIp, json, readCookie, readJson, safeReturnPath, sameOrigin, setCookie } from "./http.ts";
import { type PasskeyRow, type PurgeCounts, type SessionMethod, type SessionRow, createStore } from "./store.ts";
import { type Profile, type PublicProfile, createProfiles } from "./profile.ts";
export { postgresProfiles } from "./profile.ts";
export type {
  AvatarChoice,
  Profile,
  ProfileConfig,
  ProfileField,
  ProfileStore,
  ProfileValue,
  PublicProfile,
  StoredProfile,
} from "./profile.ts";
export type { PurgeCounts } from "./store.ts";

export { safeReturnPath } from "./paths.ts";
export { AppAuthConfigError, DEFAULT_LIMITS, LOCALES } from "./config.ts";
export type {
  AppAuthConfig,
  EmailChangeConfig,
  EmailChangeMessage,
  Limits,
  Locale,
  Logger,
  MailMessage,
  Mailer,
  Queryable,
  SecurityEvent,
} from "./config.ts";

/**
 * The signed-in user as the app sees it. `fresh`: signed in within `session.freshMinutes` (in `signIn: "passkey"` mode:
 * a passkey check that recent). `method`: how this session signed in. `passkeyCheckedAt`: when this session last proved
 * a passkey (epoch ms), null if never.
 */
export interface AuthUser {
  id: string;
  email: string;
  fresh: boolean;
  method: "code" | "passkey";
  passkeyCheckedAt: number | null;
}

/** An enrolment session (`signIn: "passkey"` mode): this person may add a first passkey, and nothing else. */
export interface EnrolmentUser {
  id: string;
  email: string;
  expiresAt: number;
}

/** Options of a session lookup (`userFromRequest`, `userFromToken`, …). */
export interface LookupOptions {
  /**
   * Default true: a lookup counts as activity and keeps the session alive (its idle clock restarts, at most every
   * 5 minutes). False: the session is checked, idle limit included, but this lookup never keeps it alive. Pass false
   * for requests the person did not make themselves (prefetches, polling, a layout's own check).
   */
  touch?: boolean;
  /**
   * What to do when the database can't be reached and the session was not checked recently enough to trust. Default
   * `"signed-out"`: the lookup answers null, as if nobody were signed in. `"throw"`: it throws
   * `SessionUnavailableError`, so the app can answer 503 instead of telling somebody that their session ended.
   */
  whenUnavailable?: "signed-out" | "throw";
}

/** The session could not be checked: it may still be open. See `LookupOptions.whenUnavailable`. */
export class SessionUnavailableError extends Error {
  constructor(options?: ErrorOptions) {
    super("the session could not be checked", options);
    this.name = "SessionUnavailableError";
  }
}

export interface AppAuth {
  /** Handles `GET`/`POST {basePath}/…`; any other path answers 404. */
  handle(request: Request): Promise<Response>;
  /** The signed-in user, or null (also for an enrolment session, which is not signed in). */
  userFromRequest(request: Request, options?: LookupOptions): Promise<AuthUser | null>;
  /** For frameworks that hand over cookies, not a Request (Next.js server components). */
  userFromToken(token: string | undefined, options?: LookupOptions): Promise<AuthUser | null>;
  /** The enrolment session of this request (`signIn: "passkey"` mode), or null. */
  enrolmentFromRequest(request: Request, options?: LookupOptions): Promise<EnrolmentUser | null>;
  enrolmentFromToken(token: string | undefined, options?: LookupOptions): Promise<EnrolmentUser | null>;
  /** Deletes expired codes, challenges, sessions and limit windows, and audit rows past retention. Also runs hourly. */
  purge(): Promise<PurgeCounts>;
  /** Ends every session of this user in this app (an admin action, or after an account change). */
  revokeUser(userId: string): Promise<number>;
  /** This person's profile, empty when they never filled one in. Null when the app has no profiles. Server-side only. */
  profile(userId: string): Promise<Profile | null>;
  /** What this person lets others see, or null: no profiles, `allowPublic` off, or not made public. */
  publicProfile(userId: string): Promise<PublicProfile | null>;
  readonly cookieNames: Readonly<{ session: string; pending: string; challenge: string }>;
  readonly basePath: string;
  /** True in `signIn: "passkey"` mode. */
  readonly passkeyOnly: boolean;
}

const CODE_TTL_MS = 10 * 60_000;
/** How long an enrolment session lasts (`signIn: "passkey"` mode). */
const ENROLMENT_MS = 15 * 60_000;
const TEN_MIN = 600;
const NIL_UUID = "00000000-0000-0000-0000-000000000000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Audit events that a person sees about themselves, and what they are called there. Anything else stays internal. */
const ACTIVITY: Record<string, (outcome: string) => string | null> = {
  signup: () => "registered",
  signin: (o) => (o === "code" ? "signed_in_code" : o === "passkey" ? "signed_in_passkey" : null),
  signout: (o) => (o === "local" ? "signed_out" : "signed_out_everywhere"),
  "session.revoke": (o) => (o === "one" ? "session_ended" : "other_sessions_ended"),
  "passkey.add": (o) => (o === "ok" ? "passkey_added" : null),
  "passkey.remove": () => "passkey_removed",
  "email.change": (o) => (o === "ok" ? "email_changed" : null),
  "account.export": () => "data_exported",
  "admin.reset": () => "reset_by_admin",
};

export function createAppAuth(config: AppAuthConfig): AppAuth {
  const c = resolveConfig(config);
  const store = createStore(c);
  const profiles = c.profile ? createProfiles(c.profile, LOCALES, c.db) : null;
  checkAccountConfig(c.account);
  const parts: readonly AccountPart[] = c.account.parts ?? [];
  // D3: the last successful check per session, used only while the database is unreachable.
  const lastGood = new Map<string, { row: SessionRow; checkedAt: number }>();

  /** An ended session is not trusted through an outage either, in this process. */
  const forget = (ids: readonly string[]) => ids.forEach((id) => lastGood.delete(id));

  const localeOf = (v: unknown): Locale =>
    (LOCALES as readonly string[]).includes(String(v)) ? (v as Locale) : c.defaultLocale;

  function sessionCookie(token: string, expiresAt: number) {
    return setCookie(c.cookies.session, token, (expiresAt - c.now()) / 1000, c.secure);
  }

  async function startSession(userId: string, method: SessionMethod, previous: string | undefined) {
    if (previous && TOKEN.test(previous)) await store.revokeSession(tokenId(previous)); // rotation: no fixation
    const token = randomToken();
    const expiresAt = await store.createSession(
      tokenId(token),
      userId,
      method,
      method === "enrolment" ? ENROLMENT_MS : undefined,
    );
    return sessionCookie(token, expiresAt);
  }

  /** Throws `SessionUnavailableError` when it can't tell; null means that there really is no open session. */
  async function check(token: string | undefined, touch = true): Promise<(SessionRow & { id: string }) | null> {
    if (!token || !TOKEN.test(token)) return null;
    const id = tokenId(token);
    const now = c.now();
    let row: SessionRow | null;
    try {
      row = await store.session(id);
    } catch (err) {
      const cached = lastGood.get(id);
      if (cached && now - cached.checkedAt <= c.outageGraceMs && now < cached.row.expiresAt) {
        c.log.warn("app_auth.store_unavailable_grace", { error: (err as Error).name });
        return { ...cached.row, id };
      }
      lastGood.delete(id);
      c.log.error("app_auth.store_unavailable", { error: (err as Error).name });
      throw new SessionUnavailableError({ cause: err });
    }
    const valid = row && !row.revoked && !row.disabled && now < row.expiresAt && now - row.lastSeenAt <= c.idleMs;
    if (!row || !valid) {
      lastGood.delete(id);
      return null;
    }
    if (lastGood.size > 10_000) lastGood.clear();
    lastGood.set(id, { row, checkedAt: now });
    if (touch && now - row.lastSeenAt > 5 * 60_000) void store.touchSession(id).catch(() => {});
    return { ...row, id };
  }

  /** `check` for the app's own lookups, which choose what an outage means. */
  async function lookup(token: string | undefined, options: LookupOptions = {}) {
    try {
      return await check(token, options.touch);
    } catch (err) {
      if (err instanceof SessionUnavailableError && options.whenUnavailable !== "throw") return null;
      throw err;
    }
  }

  /** Recent enough for sensitive changes: a sign-in, or in passkey-only mode a passkey check, within `freshMinutes`. */
  const isFresh = (s: SessionRow) =>
    c.passkeyOnly
      ? s.passkeyCheckedAt !== null && c.now() - s.passkeyCheckedAt <= c.freshMs
      : c.now() - s.authenticatedAt <= c.freshMs;

  const asUser = (s: SessionRow): AuthUser | null =>
    s.method === "enrolment"
      ? null
      : {
          id: s.userId,
          email: s.email,
          fresh: isFresh(s),
          method: s.method,
          passkeyCheckedAt: s.passkeyCheckedAt,
        };

  const asEnrolment = (s: SessionRow): EnrolmentUser | null =>
    s.method === "enrolment" ? { id: s.userId, email: s.email, expiresAt: s.expiresAt } : null;

  async function limited(kind: string, value: string | null, max: number, windowSec: number) {
    if (value === null) return null;
    const r = await store.hit(kind, value, max, windowSec);
    return r.ok ? null : r.retryAfter;
  }

  const tooMany = (retryAfter: number) => json(429, { error: "rate_limited", retryAfter });

  // --- e-mail codes

  // Mail health, shared by every address: after a failed send, every request is told "try again later" for a minute,
  // known address or not, so the answer never depends on whether the address has an account.
  let mailDownUntil = 0;

  /**
   * Sends one code e-mail in the background, after the response. The global daily budget is counted here, only for an
   * e-mail actually sent: requests for unknown addresses never use it up.
   */
  async function deliver(
    id: string,
    email: string,
    code: string,
    kind: "signin" | "register",
    locale: Locale,
    userId?: string,
  ) {
    try {
      const retry = await limited("send-global", "all", c.limits.sendGlobalPerDay, 86_400);
      if (retry !== null) {
        await store.consumeCode(id);
        c.log.warn("app_auth.global_send_budget_spent", {});
        void store.audit("code.send", "refused_send-global", userId);
        return;
      }
      const m = codeMessage(locale, c.appName, code, kind, c.host);
      await c.mailer.send({
        to: email,
        subject: m.subject,
        text: m.text,
        code,
        kind,
        locale,
        expiresInMinutes: CODE_TTL_MS / 60_000,
      });
      void store.audit("code.send", "sent", userId);
    } catch (err) {
      mailDownUntil = c.now() + 60_000;
      await store.consumeCode(id).catch(() => {});
      c.log.error("app_auth.mail_failed", { error: (err as Error).name });
      void store.audit("code.send", "mail_failed", userId);
    }
  }

  async function emailStart(request: Request, body: Record<string, unknown>): Promise<Response> {
    const email = normalizeEmail(body.email);
    if (!email) return json(400, { error: "invalid_email" });
    const purpose = body.intent === "register" ? "register" : "signin";
    const locale = localeOf(body.locale);
    const ip = clientIp(request, c.trustProxy);
    const L = c.limits;
    if (c.now() < mailDownUntil)
      return json(503, { error: "mail_unavailable", retryAfter: Math.ceil((mailDownUntil - c.now()) / 1000) });
    // Spent global budget: refused for everyone alike. It is only read here; `deliver` counts real sends.
    const global = await store.peek("send-global", "all", 86_400);
    if (global.hits >= L.sendGlobalPerDay) {
      void store.audit("code.send", "refused_send-global");
      return tooMany(global.retryAfter);
    }
    // When the next request can succeed. It follows from the limits alone, so it says nothing about the address.
    let resendAfter = 0;
    // The same limits for every address, known or not: the answer must not tell them apart.
    for (const [kind, value, max, win] of [
      ["send-ip", ip, L.sendPerIp, TEN_MIN],
      ["send-cooldown", email, 1, L.sendCooldownSeconds],
      ["send-hour", email, L.sendPerHour, 3600],
      ["send-day", email, L.sendPerDay, 86_400],
    ] as const) {
      if (value === null) continue;
      const hit = await store.hit(kind, value, max, win);
      if (!hit.ok) {
        void store.audit("code.send", `refused_${kind}`);
        return tooMany(hit.retryAfter);
      }
      if (hit.hits >= max) resendAfter = Math.max(resendAfter, hit.retryAfter);
    }
    const user = await store.userByEmail(email);
    // Who gets a code: an active account (sign in, or "register" for an address that already has one), or a new
    // address when sign-up is open. In passkey-only mode an account gets one only while it has no passkey (to enrol
    // one). Nobody else, but the response is the same.
    // The passkey count is read for every address (a nil id when unknown), so timing doesn't tell accounts apart.
    const passkeys = c.passkeyOnly ? await store.passkeyCount(user?.id ?? NIL_UUID) : 0;
    const send = user ? !user.disabled && passkeys === 0 : purpose === "register" && c.allowSignup;
    const kind: "signin" | "register" = user ? "signin" : "register";
    const token = randomToken();
    const id = tokenId(token);
    const code = sixDigitCode();
    // Earlier codes for this address stay valid: a stranger asking for a code must not void the one its owner is
    // typing. The per-address limits bound how many are live; a redeemed code voids the rest.
    await store.insertCode(id, email, purpose, hmac(c.secret, "code", id, send ? code : randomToken()), CODE_TTL_MS);
    // The e-mail goes out after the response, so known and unknown addresses take the same time.
    if (send) c.defer(deliver(id, email, code, kind, locale, user?.id));
    else void store.audit("code.send", "not_sent");
    return json(202, { ok: true, expiresIn: CODE_TTL_MS / 1000, resendAfter }, [
      setCookie(c.cookies.pending, token, CODE_TTL_MS / 1000, c.secure),
    ]);
  }

  async function emailVerify(request: Request, body: Record<string, unknown>): Promise<Response> {
    const ip = clientIp(request, c.trustProxy);
    const retry = await limited("verify-ip", ip, c.limits.verifyPerIp, TEN_MIN);
    if (retry !== null) return tooMany(retry);
    const token = readCookie(request.headers.get("cookie"), c.cookies.pending);
    if (!token || !TOKEN.test(token)) return json(400, { error: "no_pending_code" });
    const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
    if (!/^\d{6}$/.test(code)) return json(400, { error: "invalid_code" });
    const id = tokenId(token);
    const attempt = await store.attemptCode(id, c.limits.codeAttempts);
    if (!attempt.ok) {
      void store.audit("code.verify", attempt.reason);
      const status = attempt.reason === "too_many" ? 429 : 400;
      return json(status, { error: attempt.reason === "unknown" ? "no_pending_code" : attempt.reason }, [
        clearCookie(c.cookies.pending, c.secure),
      ]);
    }
    const match = attempt.codeHash !== null && sameHex(hmac(c.secret, "code", id, code), attempt.codeHash);
    if (!match) {
      const left = c.limits.codeAttempts - attempt.attempts;
      if (left <= 0) await store.consumeCode(id);
      void store.audit("code.verify", "wrong");
      return json(400, { error: "invalid_code", attemptsLeft: Math.max(0, left) });
    }
    if (!(await store.redeemCode(id))) return json(400, { error: "used" });
    await store.voidCodes(attempt.email);
    const existing = await store.userByEmail(attempt.email);
    if (existing?.disabled) {
      void store.audit("signin", "disabled", existing.id);
      return json(403, { error: "not_allowed" });
    }
    if (!existing && !c.allowSignup) return json(403, { error: "not_allowed" });
    // Passkey-only: a code never signs in an account that has a passkey (it got no code; this is a race).
    if (c.passkeyOnly && existing && (await store.passkeyCount(existing.id)) > 0) {
      void store.audit("signin", "code_refused_has_passkey", existing.id);
      return json(403, { error: "not_allowed" }, [clearCookie(c.cookies.pending, c.secure)]);
    }
    const { user, created } = await store.ensureUser(attempt.email);
    const method = c.passkeyOnly ? "enrolment" : "code";
    void store.audit(created ? "signup" : "signin", method, user.id);
    const cookie = await startSession(user.id, method, readCookie(request.headers.get("cookie"), c.cookies.session));
    return json(
      200,
      {
        user: { id: user.id, email: user.email },
        created,
        enrolment: c.passkeyOnly,
        returnTo: safeReturnPath(body.returnTo),
      },
      [cookie, clearCookie(c.cookies.pending, c.secure)],
    );
  }

  // --- passkeys

  async function passkeyLoginOptions(request: Request): Promise<Response> {
    const ip = clientIp(request, c.trustProxy);
    const retry = await limited("verify-ip", ip, c.limits.verifyPerIp, TEN_MIN);
    if (retry !== null) return tooMany(retry);
    const options = await generateAuthenticationOptions({ rpID: c.rpId, userVerification: "required" });
    const token = randomToken();
    await store.insertChallenge(tokenId(token), "passkey_login", options.challenge, null);
    return json(200, { options }, [setCookie(c.cookies.challenge, token, 300, c.secure)]);
  }

  /**
   * Verifies a passkey assertion against a challenge (user verification required) and moves the passkey's counter.
   * Returns the passkey, or null after auditing why. `owner`: the assertion must come from this user's passkey.
   */
  async function assertion(
    challenge: string,
    body: Record<string, unknown>,
    event: string,
    owner?: string,
  ): Promise<PasskeyRow | null> {
    const response = body.response as { id?: unknown } | undefined;
    const credentialId = typeof response?.id === "string" ? response.id : "";
    const key = credentialId ? await store.passkeyByCredential(credentialId) : null;
    if (!key || (owner !== undefined && key.userId !== owner)) {
      void store.audit(event, "unknown_credential", owner);
      return null;
    }
    try {
      const v = await verifyAuthenticationResponse({
        response: body.response as Parameters<typeof verifyAuthenticationResponse>[0]["response"],
        expectedChallenge: challenge,
        expectedOrigin: c.origin,
        expectedRPID: c.rpId,
        credential: {
          id: key.credentialId,
          publicKey: key.publicKey as Uint8Array<ArrayBuffer>,
          counter: key.counter,
          transports: key.transports,
        },
        requireUserVerification: true,
      });
      if (!v.verified) throw new Error("not verified");
      await store.usePasskey(key.id, v.authenticationInfo.newCounter);
      return key;
    } catch (err) {
      c.log.warn("app_auth.passkey_failed", { error: (err as Error).name });
      void store.audit(event, "failed", key.userId);
      return null;
    }
  }

  async function passkeyLoginVerify(request: Request, body: Record<string, unknown>): Promise<Response> {
    const token = readCookie(request.headers.get("cookie"), c.cookies.challenge);
    const clear = clearCookie(c.cookies.challenge, c.secure);
    if (!token || !TOKEN.test(token)) return json(400, { error: "no_challenge" });
    const ch = await store.takeChallenge(tokenId(token), "passkey_login");
    if (!ch) return json(400, { error: "challenge_expired" }, [clear]);
    const key = await assertion(ch.challenge, body, "passkey.signin");
    if (!key) return json(400, { error: "passkey_failed" }, [clear]);
    const user = await store.userById(key.userId);
    if (!user || user.disabled) return json(403, { error: "not_allowed" }, [clear]);
    void store.audit("signin", "passkey", user.id);
    const cookie = await startSession(user.id, "passkey", readCookie(request.headers.get("cookie"), c.cookies.session));
    return json(200, { user: { id: user.id, email: user.email }, returnTo: safeReturnPath(body.returnTo) }, [
      cookie,
      clear,
    ]);
  }

  /** Step-up: options to re-check one of the signed-in user's own passkeys on the current session. */
  async function passkeyConfirmOptions(request: Request, session: SessionRow): Promise<Response> {
    const ip = clientIp(request, c.trustProxy);
    const retry = await limited("verify-ip", ip, c.limits.verifyPerIp, TEN_MIN);
    if (retry !== null) return tooMany(retry);
    const keys = await store.passkeys(session.userId);
    if (keys.length === 0) return json(409, { error: "no_passkey" });
    const options = await generateAuthenticationOptions({
      rpID: c.rpId,
      userVerification: "required",
      allowCredentials: keys.map((k) => ({ id: k.credentialId, transports: k.transports })),
    });
    const token = randomToken();
    await store.insertChallenge(tokenId(token), "passkey_confirm", options.challenge, session.userId);
    return json(200, { options }, [setCookie(c.cookies.challenge, token, 300, c.secure)]);
  }

  async function passkeyConfirmVerify(
    request: Request,
    session: SessionRow & { id: string },
    body: Record<string, unknown>,
  ): Promise<Response> {
    const token = readCookie(request.headers.get("cookie"), c.cookies.challenge);
    const clear = clearCookie(c.cookies.challenge, c.secure);
    if (!token || !TOKEN.test(token)) return json(400, { error: "no_challenge" });
    const ch = await store.takeChallenge(tokenId(token), "passkey_confirm");
    if (!ch || ch.userId !== session.userId) return json(400, { error: "challenge_expired" }, [clear]);
    const key = await assertion(ch.challenge, body, "passkey.confirm", session.userId);
    if (!key) return json(400, { error: "passkey_failed" }, [clear]);
    await store.markPasskeyChecked(session.id);
    lastGood.delete(session.id);
    void store.audit("passkey.confirm", "ok", session.userId);
    return json(200, { ok: true, passkeyCheckedAt: c.now() }, [clear]);
  }

  async function passkeyRegisterOptions(session: SessionRow): Promise<Response> {
    const existing = await store.passkeys(session.userId);
    const options = await generateRegistrationOptions({
      rpName: c.appName,
      rpID: c.rpId,
      userName: session.email,
      userID: new TextEncoder().encode(session.userId),
      attestationType: "none",
      excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    const token = randomToken();
    await store.insertChallenge(tokenId(token), "passkey_register", options.challenge, session.userId);
    return json(200, { options }, [setCookie(c.cookies.challenge, token, 300, c.secure)]);
  }

  async function passkeyRegisterVerify(
    request: Request,
    session: SessionRow & { id: string },
    body: Record<string, unknown>,
  ) {
    const token = readCookie(request.headers.get("cookie"), c.cookies.challenge);
    const clear = clearCookie(c.cookies.challenge, c.secure);
    if (!token || !TOKEN.test(token)) return json(400, { error: "no_challenge" });
    const ch = await store.takeChallenge(tokenId(token), "passkey_register");
    if (!ch || ch.userId !== session.userId) return json(400, { error: "challenge_expired" }, [clear]);
    let id: string;
    let name: string;
    try {
      const v = await verifyRegistrationResponse({
        response: body.response as Parameters<typeof verifyRegistrationResponse>[0]["response"],
        expectedChallenge: ch.challenge,
        expectedOrigin: c.origin,
        expectedRPID: c.rpId,
        requireUserVerification: true,
      });
      if (!v.verified) throw new Error("not verified");
      const info = v.registrationInfo;
      name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : "Passkey";
      id = await store.addPasskey({
        userId: session.userId,
        credentialId: info.credential.id,
        publicKey: info.credential.publicKey,
        counter: info.credential.counter,
        transports: info.credential.transports ?? [],
        deviceType: info.credentialDeviceType,
        backedUp: info.credentialBackedUp,
        name,
      });
    } catch (err) {
      c.log.warn("app_auth.passkey_register_failed", { error: (err as Error).name });
      void store.audit("passkey.add", "failed", session.userId);
      return json(400, { error: "passkey_failed" }, [clear]);
    }
    const enrolment = session.method === "enrolment";
    try {
      await c.onSecurityEvent({ type: "passkey.added", userId: session.userId, passkeyId: id, enrolment });
    } catch (err) {
      // The app could not record it: the passkey must not exist without its audit entry.
      await store.dropPasskey(id);
      c.log.error("app_auth.security_event_failed", { event: "passkey.added", error: (err as Error).name });
      void store.audit("passkey.add", "event_failed", session.userId);
      return json(503, { error: "unavailable" }, [clear]);
    }
    void store.audit("passkey.add", "ok", session.userId);
    if (!enrolment) return json(200, { passkey: { id, name } }, [clear]);
    // The enrolment session has done its one job: it ends, and the person signs in with the new passkey.
    await store.revokeSession(session.id);
    lastGood.delete(session.id);
    return json(200, { passkey: { id, name }, signInRequired: true }, [
      clear,
      clearCookie(c.cookies.session, c.secure),
    ]);
  }

  // --- changing the address

  async function changeStart(
    request: Request,
    s: SessionRow & { id: string },
    body: Record<string, unknown>,
  ): Promise<Response> {
    const change = c.emailChange!;
    const email = normalizeEmail(body.email);
    if (!email) return json(400, { error: "invalid_email" });
    if (email === s.email) return json(400, { error: "same_email" });
    const locale = localeOf(body.locale);
    const L = c.limits;
    const global = await store.peek("send-global", "all", 86_400);
    if (global.hits >= L.sendGlobalPerDay) return tooMany(global.retryAfter);
    // The limits of the sign-in codes, shared with them, and one for the person who asks.
    for (const [kind, value, max, win] of [
      ["change-user", s.userId, L.sendPerHour, 3600],
      ["send-ip", clientIp(request, c.trustProxy), L.sendPerIp, TEN_MIN],
      ["send-cooldown", email, 1, L.sendCooldownSeconds],
      ["send-hour", email, L.sendPerHour, 3600],
      ["send-day", email, L.sendPerDay, 86_400],
    ] as const) {
      const retry = await limited(kind, value, max, win);
      if (retry !== null) return tooMany(retry);
    }
    // An address with an account gets no code, and the answer doesn't say so: this is no way to look up who has one.
    const taken = (await store.userByEmail(email)) !== null;
    const code = sixDigitCode();
    const codeHash = hmac(c.secret, "change", s.userId, email, taken ? randomToken() : code);
    await store.startEmailChange({ userId: s.userId, sessionId: s.id, email, codeHash, ttlMs: CODE_TTL_MS });
    if (taken) void store.audit("email.change", "not_sent", s.userId);
    else
      c.defer(
        (async () => {
          try {
            if ((await limited("send-global", "all", L.sendGlobalPerDay, 86_400)) !== null) return;
            const m = changeCodeMessage(locale, c.appName, code, c.host);
            await change.mailer.send({ to: email, ...m, kind: "confirm", code, locale });
          } catch (err) {
            c.log.error("app_auth.mail_failed", { error: (err as Error).name });
            void store.audit("email.change", "mail_failed", s.userId);
          }
        })(),
      );
    return json(202, { ok: true, expiresIn: CODE_TTL_MS / 1000 });
  }

  async function changeVerify(
    request: Request,
    s: SessionRow & { id: string },
    body: Record<string, unknown>,
  ): Promise<Response> {
    const change = c.emailChange!;
    const retry = await limited("verify-ip", clientIp(request, c.trustProxy), c.limits.verifyPerIp, TEN_MIN);
    if (retry !== null) return tooMany(retry);
    const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
    if (!/^\d{6}$/.test(code)) return json(400, { error: "invalid_code" });
    const attempt = await store.attemptEmailChange(s.userId, s.id, c.limits.codeAttempts);
    if (!attempt.ok) return json(attempt.reason === "too_many" ? 429 : 400, { error: attempt.reason });
    const to = attempt.email;
    if (!sameHex(hmac(c.secret, "change", s.userId, to, code), attempt.codeHash)) {
      void store.audit("email.change", "wrong", s.userId);
      return json(400, { error: "invalid_code", attemptsLeft: Math.max(0, c.limits.codeAttempts - attempt.attempts) });
    }
    const result = await store.changeEmail(
      { userId: s.userId, sessionId: s.id, from: s.email, to, codeHash: attempt.codeHash },
      async () => change.onChange?.({ userId: s.userId, from: s.email, to }),
    );
    if (result === "used") return json(400, { error: "used" });
    // Only somebody who reads the new address gets to know this.
    if (result === "taken") return json(409, { error: "email_taken" });
    forget([...result, s.id]);
    void store.audit("email.change", "ok", s.userId);
    const locale = localeOf(body.locale);
    c.defer(
      change.mailer
        .send({
          to: s.email,
          ...changedMessage(locale, c.appName, c.host, change.support),
          kind: "notice",
          code: null,
          locale,
        })
        .catch((err: unknown) => {
          c.log.error("app_auth.mail_failed", { error: (err as Error).name });
          void store.audit("email.change", "notice_failed", s.userId);
        }),
    );
    return json(200, { ok: true, email: to });
  }

  // --- the person's data

  const partFailed = (step: string) => (part: string, err: unknown) =>
    c.log.error("app_auth.account_part_failed", { step, part, error: (err as Error).name });

  async function exportAccount(userId: string): Promise<Response> {
    const retry = await limited("export", userId, 10, 3600);
    if (retry !== null) return tooMany(retry);
    const own = await store.exportUser(userId);
    const profile = profiles ? (await profiles.load(userId)).profile : null;
    const app = await exportParts(parts, userId, partFailed("export"));
    void store.audit("account.export", app.failed.length > 0 ? "incomplete" : "ok", userId);
    return json(200, {
      exportedAt: new Date(c.now()).toISOString(),
      incomplete: app.failed,
      data: { ...own, profile, ...app.data },
    });
  }

  async function closeAccount(s: SessionRow & { id: string }, body: Record<string, unknown>): Promise<Response> {
    // Typed by the person, so a stray click can't do this.
    if (normalizeEmail(body.confirm) !== s.email) return json(400, { error: "confirm_mismatch" });
    const reasons = await blockers(parts, s.userId);
    if (reasons.length > 0) return json(409, { error: "close_blocked", reasons });
    const { done, failed } = await eraseParts(parts, s.userId, partFailed("erase"));
    if (failed.length > 0) {
      // The account stays, so the person can see what is left and try again.
      void store.audit("account.close", "incomplete", s.userId);
      return json(503, { error: "close_incomplete", done, failed });
    }
    await profiles?.remove(s.userId);
    await store.deleteUser(s.userId);
    for (const [id, x] of lastGood) if (x.row.userId === s.userId) lastGood.delete(id);
    void store.audit("account.close", "ok");
    return json(200, { ok: true, done }, [clearCookie(c.cookies.session, c.secure)]);
  }

  // --- the person's own sessions and activity

  async function sessionList(current: { id: string; userId: string }): Promise<Response> {
    const sessions = await store.activeSessions(current.userId);
    return json(200, {
      sessions: sessions.map((s) => ({
        id: s.handle,
        current: s.id === current.id,
        method: s.method,
        signedInAt: new Date(s.createdAt).toISOString(),
        lastSeenAt: new Date(s.lastSeenAt).toISOString(),
        expiresAt: new Date(s.expiresAt).toISOString(),
      })),
    });
  }

  async function activityList(userId: string): Promise<Response> {
    const rows = await store.activity(userId, Object.keys(ACTIVITY), 50);
    const activity = rows.flatMap(({ at, event, outcome }) => {
      const type = ACTIVITY[event]!(outcome);
      return type ? [{ type, at: new Date(at).toISOString() }] : [];
    });
    return json(200, { activity: activity.slice(0, 20) });
  }

  // --- profiles

  /** Whose profile it is comes from the session alone. Only listed fields can change. */
  async function saveProfile(userId: string, body: Record<string, unknown>): Promise<Response> {
    if (!profiles) return json(404, { error: "not_found" });
    const { revision, changes } = body;
    if (!Number.isSafeInteger(revision) || !changes || typeof changes !== "object" || Array.isArray(changes))
      return json(400, { error: "invalid_request" });
    const conflict = async () =>
      json(409, { error: "profile_conflict", ...(await profiles.view(userId, await profiles.load(userId))) });
    const now = await profiles.load(userId);
    if (now.revision !== revision) return conflict();
    const result = await profiles.apply(userId, now.profile, changes as Record<string, unknown>);
    if (result.errors) return json(400, { error: "invalid_profile", fields: result.errors });
    const saved = await profiles.write(userId, result.next, now.revision);
    if (saved === null) return conflict();
    return json(200, await profiles.view(userId, { profile: result.next, revision: saved }));
  }

  // --- the router

  // Expired rows are removed at most once an hour, in the background of a request.
  let lastPurge = 0;
  function maybePurge() {
    const now = c.now();
    if (now - lastPurge < 3600_000) return;
    lastPurge = now;
    void store
      .purge(c.auditRetentionMs)
      .catch((err) => c.log.warn("app_auth.purge_failed", { error: (err as Error).name }));
  }

  async function handle(request: Request): Promise<Response> {
    maybePurge();
    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${c.basePath}/`)) return json(404, { error: "not_found" });
    const route = url.pathname.slice(c.basePath.length);
    const method = request.method.toUpperCase();
    try {
      if (method === "GET" && route === "/session") {
        const s = await check(readCookie(request.headers.get("cookie"), c.cookies.session));
        const enrolment = s ? asEnrolment(s) : null;
        return json(200, {
          user: s ? asUser(s) : null,
          ...(enrolment ? { enrolment: { email: enrolment.email, expiresAt: enrolment.expiresAt } } : {}),
        });
      }
      if (method === "GET" && route === "/account") {
        const s = await check(readCookie(request.headers.get("cookie"), c.cookies.session));
        if (!s || s.method === "enrolment") return json(401, { error: "signed_out" });
        const [createdAt, passkeys] = await Promise.all([store.userCreatedAt(s.userId), store.passkeyCount(s.userId)]);
        // Deleted between the two reads.
        if (createdAt === null) return json(401, { error: "signed_out" });
        return json(200, {
          email: s.email,
          createdAt: new Date(createdAt).toISOString(),
          passkeys,
          passkeyOnly: c.passkeyOnly,
          // What this app lets people do here, for the pages.
          can: {
            changeEmail: c.emailChange !== null,
            export: c.account.export === true,
            close: c.account.close === true,
          },
          parts: parts.map((p) => ({ name: p.name, label: p.label })),
          session: {
            method: s.method,
            signedInAt: new Date(s.authenticatedAt).toISOString(),
            expiresAt: new Date(s.expiresAt).toISOString(),
          },
        });
      }
      if (method === "GET" && (route === "/sessions" || route === "/activity")) {
        const s = await check(readCookie(request.headers.get("cookie"), c.cookies.session));
        if (!s || s.method === "enrolment") return json(401, { error: "signed_out" });
        return route === "/sessions" ? await sessionList(s) : await activityList(s.userId);
      }
      if (method === "GET" && route === "/profile" && profiles) {
        const s = await check(readCookie(request.headers.get("cookie"), c.cookies.session));
        if (!s || s.method === "enrolment") return json(401, { error: "signed_out" });
        return json(200, await profiles.view(s.userId, await profiles.load(s.userId)));
      }
      if (method === "GET" && route === "/passkeys") {
        const s = await check(readCookie(request.headers.get("cookie"), c.cookies.session));
        if (!s || s.method === "enrolment") return json(401, { error: "signed_out" });
        const list = await store.passkeys(s.userId);
        return json(200, {
          passkeys: list.map((p) => ({
            id: p.id,
            name: p.name,
            createdAt: new Date(p.createdAt).toISOString(),
            lastUsedAt: p.lastUsedAt === null ? null : new Date(p.lastUsedAt).toISOString(),
            backedUp: p.backedUp,
          })),
        });
      }
      if (method !== "POST") return json(405, { error: "method_not_allowed" });
      if (!sameOrigin(request, c.origin)) return json(403, { error: "cross_origin" });
      const body = await readJson(request);
      if (!body) return json(415, { error: "json_required" });

      switch (route) {
        case "/email/start":
          return await emailStart(request, body);
        case "/email/verify":
          return await emailVerify(request, body);
        case "/passkey/login/options":
          return await passkeyLoginOptions(request);
        case "/passkey/login/verify":
          return await passkeyLoginVerify(request, body);
      }

      const token = readCookie(request.headers.get("cookie"), c.cookies.session);
      const s = await check(token);
      if (!s) return json(401, { error: "signed_out" });
      if (s.method === "enrolment") {
        // An enrolment session may add a first passkey, or sign out; nothing else.
        if (route === "/passkey/register/options" || route === "/passkey/register/verify") {
          if ((await store.passkeyCount(s.userId)) > 0) return json(403, { error: "already_enrolled" });
          return route === "/passkey/register/options"
            ? await passkeyRegisterOptions(s)
            : await passkeyRegisterVerify(request, s, body);
        }
        if (route !== "/logout") return json(403, { error: "enrolment_only" });
      }
      const fresh = isFresh(s);
      switch (route) {
        case "/logout": {
          if (body.everywhere === true) {
            const ended = await store.revokeUserSessions(s.userId);
            forget(ended);
            void store.audit("signout", `everywhere_${ended.length}`, s.userId);
          } else {
            await store.revokeSession(s.id);
            void store.audit("signout", "local", s.userId);
          }
          lastGood.delete(s.id);
          return json(200, { ok: true }, [clearCookie(c.cookies.session, c.secure)]);
        }
        case "/sessions/revoke": {
          if (typeof body.id !== "string" || !UUID.test(body.id)) return json(400, { error: "invalid_request" });
          const ended = await store.revokeByHandle(s.userId, body.id);
          if (ended === null) return json(404, { error: "not_found" });
          forget([ended]);
          void store.audit("session.revoke", "one", s.userId);
          // Its own session: the same as signing out.
          return json(200, { ok: true }, ended === s.id ? [clearCookie(c.cookies.session, c.secure)] : []);
        }
        case "/sessions/revoke-others": {
          const ended = await store.revokeUserSessions(s.userId, s.id);
          forget(ended);
          void store.audit("session.revoke", `others_${ended.length}`, s.userId);
          return json(200, { ok: true, ended: ended.length });
        }
        case "/email/change/start":
          if (!c.emailChange) break;
          return fresh ? await changeStart(request, s, body) : json(403, { error: "fresh_required" });
        case "/email/change/verify":
          if (!c.emailChange) break;
          // The start proved who this is; the code may take longer to arrive than a session stays fresh.
          return await changeVerify(request, s, body);
        case "/account/export":
          if (!c.account.export) break;
          return fresh ? await exportAccount(s.userId) : json(403, { error: "fresh_required" });
        case "/account/close":
          if (!c.account.close) break;
          return fresh ? await closeAccount(s, body) : json(403, { error: "fresh_required" });
        case "/profile":
          if (profiles) return await saveProfile(s.userId, body);
          break;
        case "/passkey/register/options":
          if (!fresh) return json(403, { error: "fresh_required" });
          return await passkeyRegisterOptions(s);
        case "/passkey/register/verify":
          if (!fresh) return json(403, { error: "fresh_required" });
          return await passkeyRegisterVerify(request, s, body);
        case "/passkey/confirm/options":
          return await passkeyConfirmOptions(request, s);
        case "/passkey/confirm/verify":
          return await passkeyConfirmVerify(request, s, body);
        case "/passkeys/rename": {
          const name = typeof body.name === "string" ? body.name.trim().slice(0, 60) : "";
          if (!name || typeof body.id !== "string") return json(400, { error: "invalid_request" });
          const ok = UUID.test(body.id) && (await store.renamePasskey(s.userId, body.id, name));
          return ok ? json(200, { ok: true }) : json(404, { error: "not_found" });
        }
        case "/passkeys/delete": {
          if (!fresh) return json(403, { error: "fresh_required" });
          const passkeyId = body.id;
          if (typeof passkeyId !== "string" || !UUID.test(passkeyId)) return json(400, { error: "invalid_request" });
          // The app's event runs before the delete; if it throws, nothing is deleted (503 below).
          const result = await store.removePasskey(s.userId, passkeyId, c.passkeyOnly, () =>
            c.onSecurityEvent({ type: "passkey.removed", userId: s.userId, passkeyId }),
          );
          if (result === "last_passkey") return json(409, { error: "last_passkey" });
          if (result === "not_found") return json(404, { error: "not_found" });
          void store.audit("passkey.remove", "ok", s.userId);
          return json(200, { ok: true });
        }
      }
      return json(404, { error: "not_found" });
    } catch (err) {
      // Already logged. Not 401: the session may still be open.
      if (err instanceof SessionUnavailableError) return json(503, { error: "unavailable" });
      if (route === "/passkeys/delete") {
        c.log.error("app_auth.security_event_failed", { event: "passkey.removed", error: (err as Error).name });
      }
      c.log.error("app_auth.handler_failed", { route, error: (err as Error).name });
      return json(503, { error: "unavailable" });
    }
  }

  return {
    handle,
    async userFromRequest(request, options) {
      const s = await lookup(readCookie(request.headers.get("cookie"), c.cookies.session), options);
      return s ? asUser(s) : null;
    },
    async userFromToken(token, options) {
      const s = await lookup(token, options);
      return s ? asUser(s) : null;
    },
    async enrolmentFromRequest(request, options) {
      const s = await lookup(readCookie(request.headers.get("cookie"), c.cookies.session), options);
      return s ? asEnrolment(s) : null;
    },
    async enrolmentFromToken(token, options) {
      const s = await lookup(token, options);
      return s ? asEnrolment(s) : null;
    },
    async revokeUser(userId) {
      const ended = await store.revokeUserSessions(userId);
      forget(ended);
      return ended.length;
    },
    profile: async (userId) => (profiles ? (await profiles.load(userId)).profile : null),
    publicProfile: async (userId) => (profiles ? profiles.publicView(userId) : null),
    purge: () => store.purge(c.auditRetentionMs),
    cookieNames: c.cookies,
    basePath: c.basePath,
    passkeyOnly: c.passkeyOnly,
  };
}

/** A `Mailer` over the app's own SMTP server, with a small built-in client (TLS or STARTTLS, certificates verified). */
export function smtpMailer(o: {
  host: string;
  port: number;
  security: SmtpSecurity;
  user?: string;
  password?: string;
  /** `Example App <no-reply@app.example>` */
  from: string;
  /** The name announced in EHLO: the app's host. */
  heloName: string;
  ca?: string | Buffer;
}): { send(message: { to: string; subject: string; text: string }): Promise<void> } {
  const client = new SmtpClient({
    host: o.host,
    port: o.port,
    security: o.security,
    user: o.user,
    password: o.password,
    heloName: o.heloName,
    ca: o.ca,
  });
  return {
    async send(m) {
      await client.send({ from: o.from, to: [m.to], subject: m.subject, text: m.text });
    },
  };
}

export type { ResolvedConfig };
