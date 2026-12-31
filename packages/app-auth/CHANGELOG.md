# Changelog

## 1.0.0

The interface is stable; see "Versions" in the README. An app on 0.7 or later changes nothing: every new part since then
is off by default or an addition. Run `migrate()` as always.

- `useAccount`, `useSessions`, `usePasskeys` and `useActivity` in `./react`: the data and the actions without a look.
  Their actions throw `AuthError`, with a `key` and a `status`.
- `features` of the pages also takes `avatar`, `preferences`, `passkeys`, `sessions` and `activity`, all on by default.
- CI installs the packed package in Next.js apps outside the repository, goes through them in a browser, and upgrades a
  database from 0.7.0 with a session in it.

## 0.11.0

Changing the address, exporting data and deleting the account. Each is off until the app switches it on.

- `emailChange`: a recent sign-in starts the change, a code to the new address finishes it in the same session. The old
  address gets a notice, all other sessions end, and open codes for both addresses stop working. The start answers the
  same for an address that has an account already; only who reads its mail gets to know.
- `account.export`: one JSON file with the account, passkeys (names and dates), sessions, activity, roles and profile, and
  what each of the app's `parts` adds. A part that fails is named in the answer and on the page.
- `account.close`: the person types their address. Every part is asked first whether the account may go, then erases or
  anonymizes its data. The account itself goes last, so after a failure the person sees what is left and tries again.
- `<ChangeEmail />`, `<ExportData />` and `<CloseAccount />` in `./react`, `PrivacyPage` in `./pages`.
- `smtpMailer` accepts any `{ to, subject, text }`.
- Migration 6: `app_auth_email_changes`.

## 0.10.0

People see where they are signed in, and can end one session.

- `GET /sessions`, `POST /sessions/revoke` and `POST /sessions/revoke-others`: the caller's own open sessions. A session
  is named by a new random handle, never by the stored hash of its token. No device names and no locations: the package
  does not collect them.
- `GET /activity`: the person's last 20 sign-ins, sign-outs, passkey changes and resets, from the audit the package
  keeps already.
- `<Sessions />` and `<Activity />` in `./react`; `SecurityPage` shows both.
- Fixed: a session ended with "sign out everywhere" or `auth.revokeUser` could still be trusted by the same process
  during a database outage, for the length of the grace period. It no longer is.
- Migration 5: `app_auth_sessions.handle` and an index on `app_auth_audit`.

## 0.9.0

Optional profiles and preferences. Without `profile` in `createAppAuth` nothing changes, apart from an empty table.

- `createAppAuth({ profile })`: display name, language, time zone and a picture from the app's own set, all optional.
  Accounts without a profile get empty defaults; nobody has to fill anything in.
- The app adds its own fields (`text`, `longtext`, `url`, `boolean`, `choice`). The package checks, stores and shows
  them. A profile never gives a permission.
- `GET` and `POST /profile`, for the owner's full session only. A save sends the revision it is based on, so a change made
  in another tab is not overwritten (409).
- `auth.profile(userId)` for the app's server code. `auth.publicProfile(userId)` gives the fields marked `public`, and only
  if the app allows it and the person switched it on. Never an address.
- `<ProfileForm />`, `useProfile` and `<Avatar />` in `./react`; `ProfilePage` and `features={{ profile: true }}` in
  `./pages`.
- Migration 4: `app_auth_profiles`. Another store can be passed as `profile.store`.

## 0.8.0

Ready-made pages. Everything is opt-in; the unstyled components in `./react` work as before. No change to the database
tables.

- New `./pages`: `SignInPage`, `RegisterPage`, `SignInHelpPage`, `AccountPage`, `SecurityPage` and `AuthLayout`, with
  room for a logo, legal links and a footer, in English, Dutch, French and German.
- New `./styles.css`: an optional look for the pages and the components, light and dark, set with `--app-auth-…`
  variables.
- The help page explains what to do when a code doesn't come, a passkey doesn't work, or its device is lost. In
  passkey-only mode it sends people to an administrator, with contact details from the app.
- `GET /account`: address, creation date, number of passkeys and the current session. Not for enrolment sessions.
- `<Register offerPasskey />` offers a passkey after registration. `registerHref={null}` leaves the link to registration
  out. `<Passkeys passkeyOnly />` asks for a passkey check in place when a change needs one; `onChange` reports changes.
- A working [Next.js example](https://github.com/AliSafari-IT/asafarim-packages/tree/main/examples/next-account).

## 0.7.1

The forms hold up when something goes wrong. Component props stay compatible; no change to the database tables.

- After a code is sent, "Send a new code" counts down to the moment the server takes the next request. A longer limit
  of the server is honoured. The code can be entered meanwhile.
- The code form shows the address, says to use the code from the latest e-mail, and moves the focus to the field. After
  an expired, used or refused code it offers a new code instead of a field that can't work any more.
- `<Passkeys />` tells loading, empty, failed (with "Try again") and signed out (with a link to sign in) apart. A failed
  request or an answer of another shape no longer goes unnoticed, and a late answer never replaces a newer one. New
  optional props `signInHref` and `returnTo`.
- A closed passkey prompt, a device without passkeys and a passkey that exists already have their own messages.
- `<SignIn returnTo>` and `<Register returnTo>` pass the place to return to along in the link to each other, as
  `?returnTo=…`. `safeReturnPath`, new in `./server` and `./react`, reads it back safely.
- `POST /email/start` answers with `resendAfter` (seconds); `mail_unavailable` carries `retryAfter`. Both follow from the
  limits alone and are the same for any address.
- Fixed: a return path such as `/.//other.example` came through the server's check as `//other.example`. The package's
  own components did not follow it; an app with its own `onSignedIn` could have.
- `<SignIn passkeyOnly />` has a way back from the e-mail code to the passkey.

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
