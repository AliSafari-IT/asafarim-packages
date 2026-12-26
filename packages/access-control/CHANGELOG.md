# Changelog

## 0.1.0

First version, not published yet.

- `definePolicy` and `decide`: actions, roles, quotas, and one of ten reasons for every refusal.
- `./server`: the guard (`check`, `require`, `reserve`, `run`, `overview`) and the HTTP routes.
- `./postgres`: activation with history, quotas that hold under parallel requests, export and erasure of one person,
  and `recordUsage` for an app that already holds data.
- `./admin`: approve, reject, suspend, revoke and set limits, always behind the guard.
- `./react`: unstyled components for the request, the protected action and the administration list.
