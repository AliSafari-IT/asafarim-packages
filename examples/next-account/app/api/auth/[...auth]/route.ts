import { routeHandlers } from "@asafarim/app-auth/next";

import { getAuth } from "../../../../lib/auth";

export const GET = (request: Request) => routeHandlers(getAuth()).GET(request);
export const POST = (request: Request) => routeHandlers(getAuth()).POST(request);
