import { RunReport } from "../components/run-report";
import { Shell } from "../components/shell";
import { requireUser } from "../lib/guard";

export default async function Page() {
  await requireUser("/");
  return (
    <Shell>
      <h1>Reports</h1>
      <RunReport />
    </Shell>
  );
}
