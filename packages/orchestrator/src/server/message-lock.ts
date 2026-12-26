import type { ProjectId } from "@livespec/contracts";
import { serialByKey } from "./serial.ts";

/**
 * Runs `fn` once every earlier call for the same message has settled. Not reentrant: a call for the
 * message from inside `fn` never ends. A holder may take the wake lock, never the other way round.
 */
export type MessageLock = <T>(
  projectId: ProjectId,
  messageId: string,
  fn: () => Promise<T>,
) => Promise<T>;

export function createMessageLock(): MessageLock {
  const serial = serialByKey();
  return (projectId, messageId, fn) => serial(JSON.stringify([projectId, messageId]), fn);
}
