import type { WebScreen } from "@e2e-dev/web";
import { REMOTE, callRemote, ensureApp } from "./remote-bridge.ts";

export async function resetFixture(screen: WebScreen): Promise<void> {
  await ensureApp(screen);
  await callRemote(screen, REMOTE, "resetFixture");
}
