import { serveMcp } from "#lib/server/mcp/serve.ts";
import type { RequestHandler } from "./$types";

// The handler answers 405 for anything but POST; the guard still checks Host and Origin.
export const POST: RequestHandler = serveMcp;
export const GET: RequestHandler = serveMcp;
export const DELETE: RequestHandler = serveMcp;
