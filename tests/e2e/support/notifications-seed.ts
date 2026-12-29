import type { WebScreen } from "@e2e-dev/web";
import { REMOTE, callRemote, seed } from "./remote-bridge.ts";

export type WaitingRow = {
  projectId: string;
  requestId: string;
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
