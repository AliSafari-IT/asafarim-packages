import { AccessDashboard } from "@asafarim/access-control/react";

import { Shell } from "../../components/shell";
import { requireUser } from "../../lib/guard";

export default async function Page() {
  await requireUser("/access");
  return (
    <Shell>
      <h1>Your access</h1>
      <AccessDashboard actions={{ "report.run": "Run a report" }} quotas={{ reports: { label: "Reports" } }} />
    </Shell>
  );
}
