# @asafarim/access-control

Decides on the server who may do what in one app. People ask for access, an administrator of that app approves them, and
quotas keep the cost in hand. Everything lives in the app's own PostgreSQL. Nothing is sent anywhere.

It does not sign people in. Give it a function that returns the signed-in account; any sign-in works.

## Do you need it?

- **Only roles** ("editors may publish"): a table with a role per account is enough. If you sign people in with
  `@asafarim/app-auth`, its `./grants` does that.
- **Approval**: new people have to ask, and somebody decides, suspends and withdraws, with a history. Use this package.
- **Quotas**: actions cost money or space, and parallel requests must not go over a limit. Use this package.

The two go together: roles from grants through `rolesOf`, approval and quotas from here.
[examples/next-access](https://github.com/AliSafari-IT/asafarim-packages/tree/main/examples/next-access) is a complete
Next.js app with both, and with a test of every state.

## Install

```bash
npm install @asafarim/access-control
```

It needs Node.js 22, PostgreSQL and a `pg.Pool`.

## Set up

```ts
// access.ts (server only)
import { definePolicy } from "@asafarim/access-control";
import { createAccessAdmin } from "@asafarim/access-control/admin";
import { postgresStores } from "@asafarim/access-control/postgres";
import { createAccessHandler, createGuard } from "@asafarim/access-control/server";

const policy = definePolicy({
  roles: { admin: ["access.manage"] },
  quotas: {
    runs: { limit: 20, per: "user", period: "day" },
    // Money in millionths: 25 dollars a month for everybody together.
    spend: { limit: 25_000_000, per: "app", period: "month" },
  },
  actions: {
    "report.run": { access: "approved", quotas: ["runs", "spend"] },
    "access.manage": { access: "signed-in", permission: "access.manage" },
  },
});

const stores = postgresStores(pool);
export const guard = createGuard({
  policy,
  ...stores,
  authenticate: (request) => userFromRequest(request), // { id } or null
  accountActive: (userId) => isActive(userId), // for background work
  rolesOf: (userId) => rolesOf(userId),
});

const admin = createAccessAdmin({ guard, policy, ...stores, manage: "access.manage" });
export const handleAccess = createAccessHandler({
  origin: "https://app.example",
  guard,
  policy,
  activation: stores.activation,
  admin,
});
```

Create the tables before the app starts:

```ts
import { migrate } from "@asafarim/access-control/postgres";
await migrate(pool);
```

Serve `handleAccess` at `/api/access/*`. In Next.js that is `app/api/access/[...path]/route.ts` with
`export const GET = handleAccess, POST = handleAccess;`.

## Protect an action

```ts
import { accessErrorResponse } from "@asafarim/access-control/server";

export async function POST(request: Request) {
  try {
    return await guard.run(
      request,
      "report.run",
      async (reservation) => {
        const report = await makeReport();
        await reservation.settle({ spend: report.costMicros }); // what it really cost
        return Response.json(report);
      },
      { amounts: { spend: 500_000 } }, // the most it can cost
    );
  } catch (error) {
    const denied = accessErrorResponse(error);
    if (denied) return denied;
    throw error;
  }
}
```

- `run` takes the quotas **before** the work starts, in one transaction. Two requests for the last unit cannot both win.
- When the work fails, its units stay used, because money may have been spent. Call `reservation.release()` first when
  nothing was.
- Use `guard.require(request, action)` for actions without quotas.
- In a worker, check again when the job starts: `guard.check(trustedUser(job.userId), "report.run")`. A person may have been
  suspended after they queued it. `trustedUser` is for ids that your app stored, never for an id from a request.
- For a job that ends in another process, `reserve` with your own `id`, then `guard.settle(id)` or `guard.release(id)`.

## Why somebody is refused

| Reason                                                                                   | HTTP |
| ---------------------------------------------------------------------------------------- | ---- |
| `anonymous`                                                                              | 401  |
| `account_suspended`                                                                      | 403  |
| `activation_required`, `activation_pending`, `activation_rejected`, `activation_revoked` | 403  |
| `permission_missing`, `profile_incomplete`                                               | 403  |
| `quota_exhausted`                                                                        | 429  |
| `unavailable`: an unknown action, or a check that failed                                 | 503  |

A check that fails refuses. Only `public` actions without quotas stay open when the database is down.

## Show it in React

```tsx
import { AccessProvider, ManageAccess, ProtectedAction } from "@asafarim/access-control/react";

<AccessProvider>
  <ProtectedAction action="report.run">
    <RunReportButton />
  </ProtectedAction>
</AccessProvider>;
```

| Component             | What it shows                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| `<ProtectedAction />` | Its children, or the reason why not and, where it helps, a form to ask for access                  |
| `<RequestAccess />`   | Only that form                                                                                     |
| `<AccessDashboard />` | For the person: the status of the request, which actions are open, and the use of their own quotas |
| `<ManageAccess />`    | For administrators: the list, the steps, and the history and limits of one person                  |

```tsx
const quotas = {
  runs: { label: "Reports" },
  storage: { label: "Storage", format: (bytes) => `${Math.round(bytes / 1e6)} MB` },
};
<AccessDashboard actions={{ "report.run": "Run a report" }} quotas={quotas} />
<ManageAccess quotas={quotas} />
```

A menu can leave out what is closed: `links.filter((link) => !link.action || access.action(link.action).allowed)`, with
`access` from `useAccess()`. Call `access.refresh()` after an action that used a quota.

`import "@asafarim/access-control/styles.css"` is an optional look, with `--access-accent`, `--access-line`,
`--access-radius` and the other variables at its top. All texts can be replaced with `labels`. **These components only decide what a page shows. The server has
to check every action with the guard.**

## An app that already has people and data

- Approve the people who used the app before with `stores.activation.change({ userId, to: "approved", expected: "none", … })`.
- Count what they already store with `recordUsage(pool, rows)`. Both can run again without harm.

## The first administrator

Roles come from your app (`rolesOf`), so give the first person the admin role there, for example with a command on the
server. No route can do it, and administrators cannot change their own status.

## Personal data

The tables hold your account ids, the message that somebody wrote with a request, statuses with their history, and usage
counts. There are no names, addresses or IPs. `exportPerson` and `erasePerson` help with requests from people, and
`purgeUsage` removes old counts. This helps with your obligations; installing the package does not make an app compliant
with the GDPR or any other law.

## Limits

- PostgreSQL only, unless you write your own stores (`ActivationStore`, `QuotaStore`).
- One policy per app. Organisations or teams with their own rules are not part of it.
- Periods start at midnight UTC.
- It is not a rate limiter against attacks: refused requests still reach your server.

## Licence and attribution

Apache License 2.0, commercial use included. The licence requires you to keep `LICENSE` and `NOTICE` when you
redistribute this package. If you use it in a hosted service, we ask you, but do not require you, to mention it in your
documentation or third-party notices:

> Uses @asafarim/access-control by ASafariM (https://github.com/AliSafari-IT/asafarim-packages).

Installing the package does not require a fork.
