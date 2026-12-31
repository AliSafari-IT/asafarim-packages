# Sign-in and an account area in Next.js

A small app with the pages of [`@asafarim/app-auth`](../../packages/app-auth): `/login`, `/register`, `/help/sign-in`,
`/account`, `/account/profile`, `/account/security` and `/account/privacy`. The account pages are guarded on the server ([lib/guard.ts](lib/guard.ts)).

It needs an empty PostgreSQL database. From the root of the repository:

```bash
pnpm install && pnpm --filter @asafarim/app-auth build
export DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/example
export APP_AUTH_SECRET=$(openssl rand -hex 32)
pnpm --filter next-account-example migrate
pnpm --filter next-account-example dev
```

Open http://localhost:3000. The code "e-mails" appear in the terminal. With `PASSKEY_ONLY=1` the app works like a
back-office: sign in with a passkey, and use a code only to set up the first one.
