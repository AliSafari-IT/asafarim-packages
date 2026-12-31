# @asafarim/app-auth

Self-contained, same-origin sign-in for one app. Registration and sign-in with e-mail codes, passkeys for the
app's own domain, sessions, rate limits and audit, with Fetch-API handlers, a Next.js adapter and React components.

**Every installation is independent.** Accounts, codes, passkeys and sessions live in the consuming app's own database;
codes go out through the app's own mail server. No identity service, no redirect, no other domain. Installing it in a
second app gives that app its own separate accounts.

## Install

```bash
npm install @asafarim/app-auth
```

It needs Node.js 24, PostgreSQL and a `pg.Pool`.

## Install in an app (Next.js)

```ts
// lib/auth.ts (server only)
import pg from "pg";
import { createAppAuth, smtpMailer } from "@asafarim/app-auth/server";

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export const auth = createAppAuth({
  origin: "https://app.example", // the app's own origin (also the passkey origin)
  appName: "Example App",
  db: pool,
  secret: process.env.APP_AUTH_SECRET!, // ≥ 32 characters, encrypted env
  mailer: smtpMailer({
    host,
    port: 587,
    security: "starttls",
    user,
    password,
    from: "Example App <no-reply@app.example>",
    heloName: "app.example",
  }),
  trustProxy: true, // behind a reverse proxy
});
```

```ts
// the app's migrator, before start
import { migrate } from "@asafarim/app-auth/migrations";
await migrate(pool);

// app/api/auth/[...auth]/route.ts
import { routeHandlers } from "@asafarim/app-auth/next";
export const { GET, POST } = routeHandlers(auth);

// any server component or route handler
import { currentUser } from "@asafarim/app-auth/next";
const user = await currentUser(auth); // { id, email, fresh, method, passkeyCheckedAt } | null
// a request the person did not make (a prefetch, polling): check the session without keeping it alive
const quiet = await currentUser(auth, { touch: false });
```

A lookup counts as activity by default: it restarts the session's idle clock (at most every 5 minutes). With
`{ touch: false }` (on `currentUser`, `currentEnrolment`, `userFromRequest`, `userFromToken`, `enrolmentFromRequest`,
`enrolmentFromToken`) the session is still checked, idle limit included, but that lookup never keeps it alive. The
package's own routes always count as activity.

When the database can't be reached for longer than the outage window (see Security), these lookups answer `null`, as if
nobody were signed in. To answer "try again later" instead, pass `{ whenUnavailable: "throw" }` and turn
`SessionUnavailableError` (from `./server`) into a 503. Use it wherever `null` ends in "your session has ended". The
package's own routes always answer 503 `unavailable` then, never 401.

### Ready-made pages

```tsx
// app/layout.tsx
import "@asafarim/app-auth/styles.css";

// app/login/page.tsx
import { SignInPage } from "@asafarim/app-auth/pages";
import { safeReturnPath } from "@asafarim/app-auth/server";

export default async function Page({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  return <SignInPage appName="Example App" returnTo={safeReturnPath((await searchParams).returnTo)} />;
}
```

| Page             | Default path        | What it does                                                              |
| ---------------- | ------------------- | ------------------------------------------------------------------------- |
| `SignInPage`     | `/login`            | code or passkey; `passkeyOnly`, or `signup={false}` to hide registration  |
| `RegisterPage`   | `/register`         | code, then the offer of a passkey (`offerPasskey={false}` to skip)        |
| `SignInHelpPage` | `/help/sign-in`     | missing codes, failing and lost passkeys; `support` for your own contacts |
| `AccountPage`    | `/account`          | initials, address, member since, how the person signs in                  |
| `ProfilePage`    | `/account/profile`  | name, picture, preferences and the app's own fields (see Profiles)        |
| `PrivacyPage`    | `/account/privacy`  | download my data, delete my account                                       |
| `SecurityPage`   | `/account/security` | passkeys, open sessions, recent activity, sign out                        |

All take `appName`, `logo`, `aside`, `legal`, `footer`, `locale`, `theme` and the paths of the other pages (`signInHref`,
`registerHref`, `helpHref`, `accountHref`, `securityHref`, `profileHref`, `privacyHref`, `homeHref`). The pages only show data; guard the account pages
on the server with `currentUser`, as the
[Next.js example](https://github.com/AliSafari-IT/asafarim-packages/tree/main/examples/next-account) does.

The style sheet follows the page's `color-scheme` and font. Set `--app-auth-brand`, `--app-auth-brand-ink`,
`--app-auth-accent`, `--app-auth-accent-ink`, `--app-auth-bg`, `--app-auth-ink`, `--app-auth-muted`, `--app-auth-line`,
`--app-auth-field`, `--app-auth-error` and `--app-auth-radius` to fit your app; use `light-dark()` for both schemes.

### Profiles

Off by default. `profile: {}` switches on a display name, a language and a time zone; the app adds what it needs:

```ts
export const auth = createAppAuth({
  // …as above
  profile: {
    // The pictures this person may choose. Uploads stay with the app: store the file, then list it here.
    avatars: async (userId) => [{ ref: "fox", url: "/avatars/fox.svg", label: "Fox" }],
    allowPublic: true,
    fields: {
      bio: { type: "longtext", label: { en: "About you", nl: "Over jou" }, max: 500, public: true },
      website: { type: "url", label: "Website", public: true },
      news: { type: "boolean", label: "E-mail me about new features", group: "preferences" },
    },
  },
});

const own = await auth.profile(user.id); // { displayName, locale, timeZone, avatar, public, fields }
const seen = await auth.publicProfile(user.id); // only what the person lets others see, or null
```

`<ProfilePage />` (`/account/profile`) or `<ProfileForm />` shows it, and `useProfile()` is the same without a look. Pass
`features={{ profile: true }}` to the other account pages for the link. Everything is optional for the person. Nothing in a
profile may decide what somebody can do: they fill it in themselves. A name is text to show, so escape it as any other
input; React does.

`profile.store` keeps profiles somewhere else: `read`, `write` (only if the revision is still the expected one) and
`remove`.

### Changing the address, exporting data, deleting the account

All three are off by default, need a recent sign-in, and need `db` to be a `pg.Pool`.

```ts
export const auth = createAppAuth({
  // …as above
  emailChange: {
    mailer, // smtpMailer(…), or your own: { to, subject, text, kind: "confirm" | "notice", code, locale }
    support: "Write to help@app.example.", // in the notice to the old address
    onChange: async ({ userId, from, to }) => {}, // inside the change; throw to refuse it
  },
  account: {
    export: true,
    close: true,
    parts: [
      {
        name: "orders",
        label: { en: "Your orders", nl: "Je bestellingen" },
        export: (userId) => ordersOf(userId),
        blocks: async (userId) => ((await hasOpenOrder(userId)) ? "You have an open order." : null),
        erase: async (userId) => {
          await anonymizeOrders(userId);
          return { kept: "Invoices, for as long as the law requires" };
        },
      },
    ],
  },
});
```

**The address** decides who can sign in, so the change needs three things: a sign-in (in passkey-only mode a passkey
check) within `freshMinutes`, the code sent to the new address, and the session that asked. The old address gets a notice
and has no way to undo the change by itself; put a way to reach people in `support`.

**Deleting** runs every part, also when one fails, and deletes the account only once all are done. So `erase` must be safe
to repeat, and it alone decides what has to stay. With `close: true` every part needs an `erase`. Use `blocks` where the
account can't simply go, such as the last administrator. Audit rows stay for their retention, without the person. Data
that is in no part stays where it is: list everything that carries the user id. For `@asafarim/access-control`:

```ts
{ name: "access", label: "Your access", export: (id) => exportPerson(pool, id), erase: (id) => erasePerson(pool, id) }
```

`<PrivacyPage />` (`/account/privacy`, linked with `features={{ privacy: true }}`) shows the export and the deletion;
`SecurityPage` shows the change of address when it is on.

### Components

```tsx
// app/login/page.tsx, app/register/page.tsx, app/account/security/page.tsx (client components)
import { SignIn, Register, Passkeys, SignOut } from "@asafarim/app-auth/react";
<SignIn locale="en" returnTo="/runs" />
<Register />
<Passkeys />
<SignOut everywhere />
```

The components are unstyled; import `styles.css`, or style the `app-auth-…` classes in the app.

The links between `<SignIn />` and `<Register />` carry `returnTo` along as `?returnTo=…`. Read it back in the page with
`safeReturnPath`, which turns anything but a local path into `/`:

```tsx
// app/login/page.tsx
import { SignIn } from "@asafarim/app-auth/react";
import { safeReturnPath } from "@asafarim/app-auth/server"; // in a client component: from ./react

export default async function Page({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  return <SignIn returnTo={safeReturnPath((await searchParams).returnTo)} />;
}
```

### Three levels

1. **Pages** (`./pages`), as above. `features` chooses the parts: `profile` and `privacy` are off until you switch them on;
   `avatar`, `preferences`, `passkeys`, `sessions` and `activity` are on until you switch them off. This only hides them.
2. **Components** (`./react`): `SignIn`, `Register`, `SignOut`, `Passkeys`, `ProfileForm`, `Avatar`, `Sessions`, `Activity`,
   `ChangeEmail`, `ExportData`, `CloseAccount`, in your own pages.
3. **Hooks** (`./react`), to draw everything yourself: `useAccount`, `useProfile`, `useSessions`, `usePasskeys`,
   `useActivity`. Each has a `state` (`loading`, `ready`, `failed`, `signed_out`) and `reload`.

```tsx
import { AuthError, usePasskeys } from "@asafarim/app-auth/react";

const { passkeys, state, add, remove } = usePasskeys();
try {
  await remove(id);
} catch (error) {
  if (error instanceof AuthError && error.key === "fresh_required") askToSignInAgain();
}
```

Without React, call the endpoints below.

### Your own code e-mail

`mailer` is any `{ send(message) }`. Besides the ready plain-text `subject` and `text`, the message carries `code`,
`kind` (`signin` or `register`), `locale` and `expiresInMinutes`, so an app can render the e-mail with its own template
or put it on its own mail queue (an outbox) rather than talk SMTP from the request. A `send` that resolves counts as
sent (the daily budget); one that throws gives every address `mail_unavailable` for a minute.

## Passkey-only sign-in (a back-office)

For staff tools, where an e-mail code alone must not open the app (0.5.0):

```ts
export const auth = createAppAuth({
  // …as above
  signIn: "passkey",
  allowSignup: false, // invite-only: accounts come from createAdmin(db).createUser(...)
  session: { absoluteMinutes: 480, idleMinutes: 30, freshMinutes: 10 },
  onSecurityEvent: async (e) => audit(e), // passkey.added / passkey.removed, into the app's own audit trail
});
```

- **Sign-in needs a passkey.** An e-mail code goes only to an active account that has **no** passkey yet (a new
  member, or after `resetUser`). Its session is an **enrolment session**: for 15 minutes it can add one passkey and
  sign out, nothing else. `userFromRequest`/`currentUser` return `null` for it; `enrolmentFromRequest` /
  `currentEnrolment` return it. Once the passkey is added the enrolment session ends and the person signs in with it.
  Every address still gets the same answer to `email/start`.
- **Fresh** means a passkey check within `freshMinutes`: the passkey sign-in itself, or a step-up with
  `POST /passkey/confirm/*` (`confirmPasskey()` in `./react`). A code session is never fresh. Use `user.fresh` (or
  `user.passkeyCheckedAt`) to guard sensitive actions.
- A user always keeps at least one passkey (`last_passkey`). Lost all of them: an admin runs `resetUser`.
- `<SignIn passkeyOnly />` shows the passkey button and a link to set one up with an e-mail code.

### Administration (`./admin`)

```ts
import { createAdmin } from "@asafarim/app-auth/admin";
const admin = createAdmin(pool);
await admin.createUser({ email, id? });   // invite; `id` keeps an id from another system
await admin.importPasskey({ userId, credentialId, publicKey /* COSE bytes */, counter, transports, … }); // migration
await admin.resetUser(userId);           // deletes passkeys, ends sessions, voids codes
await admin.setDisabled(userId, true);    // and ends sessions
await admin.isActive(userId);             // for background work, where there is no session
await admin.usersById([userId]);          // ids to addresses, for an administration page
```

Server-side only, never over HTTP. It needs only the database, so a migrator can use it. A passkey imported from another
library keeps working when the app's origin (the RP ID) is the same.

### Security events

`onSecurityEvent` receives `{ type: "passkey.added", userId, passkeyId, enrolment }` and
`{ type: "passkey.removed", userId, passkeyId }` (never a credential id or key). It is awaited: an added passkey whose
event throws is deleted again and the request fails (503); for a removal the event runs first, and nothing is deleted
if it throws. So the app's audit trail never misses a factor change.

## Endpoints (under `basePath`, default `/api/auth`)

| Method | Route                                                   |                                                                                                                          |
| ------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/session`                                              | `{ user: { id, email, fresh, method, passkeyCheckedAt } \| null, enrolment? }`                                           |
| GET    | `/account`                                              | the address, creation date, number of passkeys and this session                                                          |
| GET    | `/profile`                                              | the profile, its revision and what the form needs; 404 or 405 without `profile`                                          |
| POST   | `/profile`                                              | `{ revision, changes }`; 400 `invalid_profile` with `fields`, 409 `profile_conflict`                                     |
| GET    | `/sessions`                                             | the open sessions of this person: `{ id, current, method, signedInAt, lastSeenAt, expiresAt }`                           |
| POST   | `/sessions/revoke`, `/sessions/revoke-others`           | end one (`{ id }`), or all but this one; 404 for one that is not theirs or has ended                                     |
| GET    | `/activity`                                             | the last 20 events of this person's sign-in, for `auditRetentionDays`                                                    |
| POST   | `/email/start`                                          | `{ email, intent: "signin" \| "register", locale? }` → 202 `{ expiresIn, resendAfter }`, always the same for any address |
| POST   | `/email/verify`                                         | `{ code, returnTo? }` → session cookie                                                                                   |
| POST   | `/passkey/login/options`, `/passkey/login/verify`       | passkey sign-in (discoverable credentials)                                                                               |
| POST   | `/passkey/register/options`, `/passkey/register/verify` | add a passkey (fresh, or a first one in an enrolment session)                                                            |
| POST   | `/passkey/confirm/options`, `/passkey/confirm/verify`   | step-up: re-check one of the user's own passkeys on this session                                                         |
| GET    | `/passkeys`                                             | the user's passkeys                                                                                                      |
| POST   | `/passkeys/rename`, `/passkeys/delete`                  | delete needs a fresh session; passkey-only mode keeps the last one                                                       |
| POST   | `/email/change/start`, `/email/change/verify`           | `{ email, locale? }`, then `{ code, locale? }`; with `emailChange`                                                       |
| POST   | `/account/export`, `/account/close`                     | the export; `{ confirm: address }` deletes; with `account`                                                               |
| POST   | `/logout`                                               | `{ everywhere?: boolean }`                                                                                               |

Every POST must be same-origin (`Origin` equal to `origin`, or `Sec-Fetch-Site: same-origin`) and JSON.

## Security

- Codes: 6 digits from a CSPRNG, stored as HMAC-SHA-256, 10 minutes, single use, 5 attempts.
- Limits per address (1 per minute, 5 an hour, 20 a day) and per client IP (from the trusted proxy only). Set
  `trustProxy: true` behind a reverse proxy: without it there is no per-IP limit.
- A global daily budget of code e-mails (`sendGlobalPerDay`). Only e-mails actually sent count; once it is spent,
  every request is refused alike until the next day.
- No account probing: `email/start` answers the same, in the same time, whether or not the address has an account.
  The code e-mail goes out after the response (`defer`); after a failed send, every address is told
  `mail_unavailable` for one minute.
- A new code doesn't void earlier ones (a stranger can't cancel the code its owner is typing); redeeming one voids the
  rest for that address.
- Passkeys: `@simplewebauthn/server`; RP ID and origin from config, never from the request; user verification required.
- Cookies: `__Host-` names, `HttpOnly`, `Secure`, `SameSite=Lax`, no `Domain`. Database rows hold only token hashes.
- Sessions: 30-day absolute and 7-day idle bounds by default (`session.*Days` or `session.*Minutes`), rotated at
  sign-in, revocable (here or everywhere). While the
  database is unreachable a session checked in the last 15 minutes stays valid; after that
  nobody gets in until the database is back, but the session itself is not ended. With several processes, a session ended
  just before an outage can stay trusted for that window in a process other than the one that ended it; shorten
  `session.storeOutageGraceMinutes` if that matters to you.
- No passwords, no external providers, no custom cryptography.

## Tables

`migrate()` creates `app_auth_users`, `app_auth_codes`, `app_auth_sessions`, `app_auth_passkeys`,
`app_auth_challenges`, `app_auth_limits`, `app_auth_audit`, `app_auth_grants`, `app_auth_profiles`, `app_auth_email_changes` and `app_auth_migrations` in the app's database.

Retention: once an hour (in the background of a request) and on `auth.purge()`, expired codes and challenges, ended
sessions (a day after expiry or revocation), old limit windows and audit rows past `auditRetentionDays` (default 90)
are deleted. Users and passkeys are kept.

## Versions

From 1.0.0 on, these change only with a new major version: what the entry points in `package.json` export, the props,
the configuration, the endpoints with their answers and error codes, the `app-auth-…` classes and the `--app-auth-…`
variables. New optional parts come with a minor version. An answer may get new fields, and the list of activities new
kinds, so ignore what you don't know.

Migrations only go forward, and `migrate()` can run at every start and from several processes at once. The tables are
not part of the interface: read them through the package. Texts on the screen may improve in any version.

To upgrade: install, run `migrate()`, deploy. Sessions and passkeys stay valid. The previous version keeps working on the
migrated tables, so a rolling deployment or going back is possible within a major version.

## Attribution and licence

Apache License 2.0, commercial use included. The licence requires you to keep `LICENSE` and `NOTICE` when you
redistribute this package. If you use it in a hosted service, we ask you, but do not require you, to mention it in your
documentation or third-party notices:

> Uses @asafarim/app-auth by ASafariM (https://github.com/AliSafari-IT/asafarim-packages).

Installing the package does not require a fork. `src/smtp.ts` is part of this package and has the same licence.
