import { getAuth } from "../../../../lib/auth";

export const GET = (request: Request) => getAuth().handle(request);
export const POST = GET;
