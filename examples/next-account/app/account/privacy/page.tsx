import { PrivacyPage } from "@asafarim/app-auth/pages";

import { requireUser } from "../../../lib/guard";
import { appName } from "../../../lib/page";

export default async function Page() {
  await requireUser("/account/privacy");
  return <PrivacyPage appName={appName} features={{ profile: true, privacy: true }} />;
}
