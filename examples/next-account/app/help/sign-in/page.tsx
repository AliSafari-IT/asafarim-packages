import { SignInHelpPage } from "@asafarim/app-auth/pages";

import { passkeyOnly } from "../../../lib/auth";
import { type Search, appName, returnPath } from "../../../lib/page";

export default async function Page({ searchParams }: { searchParams: Search }) {
  return <SignInHelpPage appName={appName} returnTo={await returnPath(searchParams)} passkeyOnly={passkeyOnly()} />;
}
