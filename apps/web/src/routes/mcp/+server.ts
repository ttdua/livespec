import { McpHandlerToken } from "#lib/server/composition/tokens.ts";
import type { RequestHandler } from "./$types";

// The handler answers 405 for anything but POST; the guard already bypassed the browser cookie.
const serve: RequestHandler = ({ request, locals }) =>
  locals.scope.resolve(McpHandlerToken)(request);

export const POST = serve;
export const GET = serve;
export const DELETE = serve;
