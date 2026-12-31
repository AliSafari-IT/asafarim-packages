import { accessErrorResponse } from "@asafarim/access-control/server";

import { getAccess } from "../../../lib/access";
import { origin } from "../../../lib/auth";

/** The action itself. It asks the guard, whatever the page showed. */
export async function POST(request: Request) {
  if (request.headers.get("origin") !== origin()) return Response.json({ error: "bad_origin" }, { status: 403 });
  try {
    return await getAccess().guard.run(request, "report.run", async () =>
      Response.json({ report: `Report of ${new Date().toISOString()}` }),
    );
  } catch (error) {
    const denied = accessErrorResponse(error);
    if (denied) return denied;
    throw error;
  }
}
