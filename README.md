# asafarim-packages

Building blocks for independent web apps. Each app runs them itself, with its own database, its own users and its own
rules. Nothing calls a central service.

| Package                                               | What it does                                                                  |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| [`@asafarim/access-control`](packages/access-control) | Who may do what in one app: approval by an administrator, permissions, quotas |
| [`@asafarim/app-auth`](packages/app-auth)             | Sign-in for one app: e-mail codes, passkeys, sessions                         |
| [`@asafarim/app-dock`](packages/app-dock)             | A floating dock of app logos in categories, for the side of a page            |

[![A dock of app logos at the left of a web page, with the name of each logo in a tooltip](packages/app-dock/docs/dock.svg)](packages/app-dock)

They work together or apart. `@asafarim/app-dock` is on npm, with a
[demo](https://alisafari-it.github.io/asafarim-packages/app-dock/). The other two are not published yet: a package has
`"private": true` until its first release, so it cannot be published by accident.

## Work on the packages

```bash
pnpm install
```

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres pnpm test
```

The tests create their own databases and drop them. Without `TEST_DATABASE_URL` the database tests are skipped; in CI
that is an error. `pnpm build && pnpm check:pack` checks the files that a user would get.

`pnpm build && pnpm test:browser` runs the checks in Chromium (once: `pnpm exec playwright install chromium`).
`pnpm build && pnpm check:install`, with `TEST_DATABASE_URL`, installs the packed packages in the example apps outside
this repository, goes through them in Chromium, and upgrades a database from an older version.

[examples/next-account](examples/next-account) is a Next.js app with sign-in pages and an account area.
[examples/next-access](examples/next-access) adds approval, roles and quotas.

## Release a package

Raise `version` in the `package.json` of the package, describe it in its `CHANGELOG.md`, and merge to `main`. The
[Publish workflow](.github/workflows/publish.yml) then puts it on npm, creates a GitHub release such as
`app-dock-v0.2.0` with that part of the changelog, and reports to Discord. It skips versions that are already on npm and
packages with `"private": true`. For a first release, remove that line.

Each push to `main` also puts the demos in `demos/` on GitHub Pages. To work on one, run `pnpm build` and then
`pnpm --filter app-dock-demo dev`.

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
