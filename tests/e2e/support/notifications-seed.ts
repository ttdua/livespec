import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";
import { REMOTE, callRemote, seed, statusOf } from "./remote-bridge.ts";

const NOTIFICATIONS = "/src/lib/features/notifications/remote/notifications.remote.ts";

export type WaitingRow = {
  projectId: string;
  requestId: string;
  ask: string;
  whyNow: string;
  round?: number;
};

export async function setAttention(
  screen: WebScreen,
  projectId: string,
  count: number,
): Promise<void> {
  await callRemote(screen, REMOTE, "setAttention", { projectId, count });
}

/** Stores a waiting request and announces it as opened. */
export async function seedWaitingRequest(screen: WebScreen, row: WaitingRow): Promise<void> {
  await seed(screen, "seedWaitingRequest", row);
}

/** Whether the server holds an open newly-waiting feed for the project. */
export async function feedActive(screen: WebScreen, projectId: string): Promise<boolean> {
  return v.parse(v.boolean(), await seed(screen, "feedActive", { projectId }));
}

/** Calls the `newlyWaiting` live query from the page; resolves to the rejection's status, if any. */
export async function newlyWaitingStatus(screen: WebScreen, projectId: string): Promise<number> {
  return statusOf(screen, NOTIFICATIONS, "newlyWaiting", { projectId, leaseId: "e2e-status" });
}
