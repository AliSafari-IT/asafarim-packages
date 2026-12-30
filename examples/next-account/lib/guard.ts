import { currentUser } from "@asafarim/app-auth/next";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { getAuth } from "./auth";

/** For pages that only a signed-in person may open. The check is here, on the server; the page only shows. */
export async function requireUser(path: string) {
  await connection(); // never at build time
  const user = await currentUser(getAuth(), { whenUnavailable: "throw" });
  if (!user) redirect(`/login?returnTo=${encodeURIComponent(path)}`);
  return user;
}
