# Changelog

## 0.7.0

A database that can't be reached no longer looks like a session that ended.

- The routes answer 503 `unavailable` instead of 401 `signed_out` when the session could not be checked. `GET /session`
  does too; it answered 200 with `user: null`. Clients that read `/session` have to allow for a 503.
- New lookup option `whenUnavailable: "throw"`: `userFromRequest`, `userFromToken`, `currentUser` and the enrolment
  lookups throw `SessionUnavailableError` instead of returning null. The default is unchanged.
- `POST /passkeys/rename` answers 503, not 404, when the database fails.
- `<SignOut />` says so when signing out failed. It used to go on as if the person were signed out.
- No change to the database tables.

## 0.6.0

First version in the `asafarim-packages` repository, under the Apache License 2.0. Up to 0.5.1 the package lived
elsewhere under another licence. The database tables, routes and existing functions did not change.

- `createAdmin(db).isActive(userId)`: does the account exist, and is it not disabled? For background work.
- `createAdmin(db).usersById(ids)`: ids to addresses, for an administration page.
- The mail client behind `smtpMailer` is now part of the package. There is no private dependency any more.

## 0.5.1

- Session lookups take `{ touch: false }`: the session is checked, idle limit included, but the lookup does
  not restart its idle clock. Use it for requests the person did not make (prefetches, polling, a layout's own
  check), so only real activity keeps a short back-office session alive. The default is unchanged (`touch: true`).

## 0.5.0

Passkey-only sign-in for staff tools. Everything is opt-in: with no new
options an installation behaves as in 0.4.0.

- `signIn: "passkey"`: sign-in needs a passkey. An e-mail code goes only to an account without a passkey and opens a
  15-minute **enrolment session** that can add one passkey and nothing else (`userFromRequest` returns null for it;
  new `enrolmentFromRequest` / `enrolmentFromToken`, `currentEnrolment` in `./next`). In this mode `fresh` means a
  passkey check within `freshMinutes`, and a user always keeps one passkey (`last_passkey`).
- Step-up: `POST /passkey/confirm/options` and `/passkey/confirm/verify` re-check one of the signed-in user's own
  passkeys on the current session. `AuthUser` gains `method` and `passkeyCheckedAt`.
- `session.absoluteMinutes` / `session.idleMinutes`, for short sessions (instead of the day values).
- `./admin`: `createAdmin(db)` with `createUser` (optionally keeping an id), `importPasskey` (from another library, same
  RP ID), `resetUser` and `setDisabled`, for invite-only apps and migrations.
- `onSecurityEvent` for `passkey.added` / `passkey.removed`, awaited so the app's own audit can't miss a factor change.
- `./react`: `<SignIn passkeyOnly />` and `confirmPasskey()`.
- Migration 3: session method `enrolment`, `app_auth_sessions.passkey_checked_at` (back-filled for passkey sessions),
  challenge kind `passkey_confirm`.
- Tests sign in, confirm and register with a software passkey through the real WebAuthn verification.

## 0.4.0

- `Mailer.send` also receives the code e-mail's content as fields: `code`, `kind` (`signin` or `register`),
  `locale` and `expiresInMinutes`, next to the ready-made `subject` and `text`. An app can render its own e-mail (its
  template and branding) or hand the message to its own mail queue instead of sending the package's plain text.
  Additive: `smtpMailer` and existing mailers are unchanged.

## 0.3.0

- `./grants`: the app's own roles per user, in its own database (migration 2, `app_auth_grants`). Grant and
  revoke by the e-mail of an existing account, `rolesOf(userId)` limited to the configured roles, `list()`. Optional
  for any app.

## 0.2.0

Fixes from a review, before any app uses the package in production:

- The global daily send budget counts only e-mails actually sent. Requests for addresses without an account no longer
  use it up, so anonymous requests can't lock everyone out of e-mail sign-in. A spent budget refuses every address
  alike.
- `email/start` takes the same time and gives the same answer for any address: the code e-mail goes out after the
  response (new `defer` option for serverless hosts), and after a failed send every address gets `mail_unavailable`
  for a minute.
- A new code no longer voids earlier ones; redeeming a code voids the rest for that address.
- Retention: `auth.purge()`, also run hourly, deletes expired codes (including those for unknown addresses),
  challenges, ended sessions, old limit windows and audit rows past `auditRetentionDays` (default 90).
- JSON bodies over 16 KiB are refused while reading, not after buffering them.
- A passkey's signature counter can't move backwards when two sign-ins race.

## 0.1.0

First release: self-contained, same-origin authentication for one app. E-mail-code registration and sign-in,
passkeys for the app's own domain, sessions (absolute, idle and fresh bounds, sign out here or everywhere, a 15-minute
bound while the database is unreachable), rate limits, audit; `./server`, `./migrations`, `./next`, `./react`.
