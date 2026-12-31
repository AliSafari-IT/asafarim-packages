import { ManageAccess } from "@asafarim/access-control/react";
import { notFound } from "next/navigation";

import { Shell } from "../../components/shell";
import { allowed } from "../../lib/guard";

export default async function Page() {
  if (!(await allowed("/admin", "access.manage"))) notFound();
  return (
    <Shell>
      <h1>People</h1>
      <ManageAccess quotas={{ reports: { label: "Reports" } }} />
    </Shell>
  );
}
