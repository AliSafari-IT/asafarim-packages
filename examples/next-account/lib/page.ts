import { safeReturnPath } from "@asafarim/app-auth/server";

export const appName = "Example App";

export type Search = Promise<{ returnTo?: string | string[] }>;
/** The place to return to, from `?returnTo=…`. Anything but a path of this app becomes `fallback`. */
export async function returnPath(search: Search, fallback = "/account") {
  const { returnTo } = await search;
  return returnTo === undefined ? fallback : safeReturnPath(returnTo);
}
