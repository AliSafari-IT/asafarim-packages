# Changelog

## 0.2.0

- `AccessDashboard`: a person sees the status of the request, which actions are open and why others are not, and how
  much of each own limit is used.
- `ManageAccess` opens the history and the limits of one person, says what it did, and shows a list that failed to load
  as a failure instead of an empty list.
- `guard.usage` and `admin.usage`, with the routes `GET usage` and `GET admin/usage`. How much the whole app uses is not
  shown to people.
- `GET admin/history` has the name of who made a change.
- `./styles.css`: an optional look.
- An example app with accounts, approval and quotas.

## 0.1.0

First version, not published yet.

- `definePolicy` and `decide`: actions, roles, quotas, and one of ten reasons for every refusal.
- `./server`: the guard (`check`, `require`, `reserve`, `run`, `overview`) and the HTTP routes.
- `./postgres`: activation with history, quotas that hold under parallel requests, export and erasure of one person,
  and `recordUsage` for an app that already holds data.
- `./admin`: approve, reject, suspend, revoke and set limits, always behind the guard.
- `./react`: unstyled components for the request, the protected action and the administration list.
