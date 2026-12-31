import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { getAccess } from "./access";
import { origin } from "./auth";

type Action = Parameters<ReturnType<typeof getAccess>["guard"]["check"]>[1];

/** The request behind a server component, for the guard. */
async function currentRequest() {
  await connection(); // never at build time
  return new Request(origin(), { headers: new Headers(await headers()) });
}

export async function requireUser(path: string) {
  const request = await currentRequest(); // first, so that a build never opens the database
  const userId = await getAccess().guard.identify(request);
  if (!userId) redirect(`/login?returnTo=${encodeURIComponent(path)}`);
}

/** May this person open the page? The menu hides the link, but anybody can type the address. */
export async function allowed(path: string, action: Action) {
  await requireUser(path);
  const request = await currentRequest();
  return (await getAccess().guard.check(request, action)).allowed;
}
