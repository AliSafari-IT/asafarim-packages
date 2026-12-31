# Approval, roles and quotas in Next.js

People sign in with [`@asafarim/app-auth`](../../packages/app-auth), and
[`@asafarim/access-control`](../../packages/access-control) decides what they may do. A new person asks for access, an
administrator approves, and then the person can run three reports a day.

| File                                                 | What it shows                                                        |
| ---------------------------------------------------- | -------------------------------------------------------------------- |
| [lib/access.ts](lib/access.ts)                       | The rules, and how an account of app-auth becomes a person here      |
| [app/api/reports/route.ts](app/api/reports/route.ts) | The action: the guard checks and counts it, whatever the page showed |
| [components/shell.tsx](components/shell.tsx)         | A menu without the links that this person cannot open                |
| [components/dock.tsx](components/dock.tsx)           | The same for the shortcuts of `@asafarim/app-dock`                   |
| [app/access/page.tsx](app/access/page.tsx)           | `AccessDashboard`: status, actions and usage                         |
| [app/admin/page.tsx](app/admin/page.tsx)             | `ManageAccess`, behind a check on the server                         |
| [test/states.test.ts](test/states.test.ts)           | Every state, called directly without a page                          |

It needs an empty PostgreSQL database. From the root of the repository:

```bash
pnpm install && pnpm --filter "./packages/*" build
export DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/example_access
export APP_AUTH_SECRET=$(openssl rand -hex 32)
pnpm --filter next-access-example migrate
pnpm --filter next-access-example dev
```

Open http://localhost:3000 and register; the code "e-mails" appear in the terminal. Then make that account an
administrator, and register a second one in another browser to approve:

```bash
pnpm --filter next-access-example make-admin you@example.com
```
