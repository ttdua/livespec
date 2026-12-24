import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";
import { REMOTE, callRemote, statusOf, ensureApp } from "./remote-bridge.ts";

const USAGE = "/src/lib/features/usage/remote/usage.remote.ts";

const seededUsageSchema = v.object({
  projects: v.array(v.object({ id: v.string(), name: v.string() })),
  changes: v.array(v.object({ id: v.string(), name: v.string(), projectId: v.string() })),
});

export type SeededUsage = v.InferOutput<typeof seededUsageSchema>;

export async function seedUsage(screen: WebScreen, days?: 1 | 20): Promise<SeededUsage> {
  await ensureApp(screen);
  const json = await callRemote(
    screen,
    REMOTE,
    "seedUsage",
    ...(days === undefined ? [] : [{ days }]),
  );
  return v.parse(seededUsageSchema, JSON.parse(v.parse(v.string(), json)));
}

export async function usageCalls(screen: WebScreen): Promise<number> {
  return v.parse(v.number(), await callRemote(screen, REMOTE, "usageCalls"));
}

/** The HTTP status of the error `getUsageCosts` rejects with, or 0 when it resolves. */
export async function getUsageCostsStatus(
  screen: WebScreen,
  arg: { window: string; timeZone: string; groupBy: string },
): Promise<number> {
  await ensureApp(screen);
  return statusOf(screen, USAGE, "getUsageCosts", arg);
}
