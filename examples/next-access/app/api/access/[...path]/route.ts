import { getAccess } from "../../../../lib/access";

export const GET = (request: Request) => getAccess().handle(request);
export const POST = GET;
