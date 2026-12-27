# asafarim-packages

Building blocks for independent web apps. Each app runs them itself, with its own database, its own users and its own
rules. Nothing calls a central service.

| Package                                               | What it does                                                                  |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| [`@asafarim/access-control`](packages/access-control) | Who may do what in one app: approval by an administrator, permissions, quotas |
| [`@asafarim/app-auth`](packages/app-auth)             | Sign-in for one app: e-mail codes, passkeys, sessions                         |
| [`@asafarim/app-dock`](packages/app-dock)             | A floating dock of app logos in categories, for the side of a page            |

They work together or apart. **Status: not published to npm yet.** Every package has `"private": true` until its first
release, so it cannot be published by accident.

## Work on the packages

```bash
pnpm install
```

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres pnpm test
```

The tests create their own databases and drop them. Without `TEST_DATABASE_URL` the database tests are skipped; in CI
that is an error. `pnpm build && pnpm check:pack` checks the files that a user would get.

## Rules for this repository

- No names, domains, addresses, credentials or business rules of a particular app.
- What decides something runs on the server. The React parts only show it.
- A package does not need another package from this repository to work.

## Licence and attribution

[Apache License 2.0](LICENSE), commercial use included. When you redistribute a package, the licence requires you to keep
`LICENSE` and `NOTICE`. If you use one in a hosted service, we ask you, but do not require you, to mention it in your
documentation or third-party notices:

> Uses @asafarim/access-control by ASafariM (https://github.com/AliSafari-IT/asafarim-packages).

You can install a package without forking this repository. A fork, where you make one, keeps the same licence files.
