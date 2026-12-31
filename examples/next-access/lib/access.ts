import { definePolicy } from "@asafarim/access-control";
import { createAccessAdmin } from "@asafarim/access-control/admin";
import { postgresStores } from "@asafarim/access-control/postgres";
import { createAccessHandler, createGuard } from "@asafarim/access-control/server";
import { createAdmin } from "@asafarim/app-auth/admin";
import { createGrants } from "@asafarim/app-auth/grants";

import { getAuth, getPool, origin } from "./auth";

/** The rules of this app. */
export const policy = definePolicy({
  roles: { admin: ["access.manage"] },
  quotas: { reports: { limit: 3, per: "user", period: "day" } },
  actions: {
    "report.run": { access: "approved", quotas: ["reports"] },
    "access.manage": { access: "signed-in", permission: "access.manage" },
  },
});

function make() {
  const pool = getPool();
  const accounts = createAdmin(pool);
  const grants = createGrants({ db: pool, roles: ["admin"] });
  const stores = postgresStores(pool);
  const guard = createGuard({
    policy,
    ...stores,
    // The whole link between the two packages: the id of the account is the id of the person here. When the session
    // cannot be checked, this throws, and the guard refuses with "unavailable" instead of "not signed in".
    authenticate: async (request) => {
      const user = await getAuth().userFromRequest(request, { whenUnavailable: "throw" });
      return user && { id: user.id };
    },
    accountActive: (userId) => accounts.isActive(userId),
    rolesOf: (userId) => grants.rolesOf(userId),
  });
  const admin = createAccessAdmin({ guard, policy, ...stores, manage: "access.manage" });
  const handle = createAccessHandler({
    origin: origin(),
    guard,
    policy,
    activation: stores.activation,
    admin,
    // Only administrators get these.
    describeUsers: async (ids) =>
      Object.fromEntries((await accounts.usersById(ids)).map((user) => [user.id, user.email])),
  });
  return { guard, handle };
}

let access: ReturnType<typeof make> | undefined;
/** Made at the first request, so a build needs no database. */
export const getAccess = () => (access ??= make());
