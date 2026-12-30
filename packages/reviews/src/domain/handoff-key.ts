import { parseId, type FindingId } from "@livespec/contracts";

const HANDOFF_KEY = /^finding:(.+):handoff$/;

/** The idempotency key of a finding's handoff effect and handoff Input. */
export const handoffKey = (id: FindingId): string => `finding:${id}:handoff`;

/** The finding a key of `handoffKey` names; `undefined` for any other key. */
export function findingOfHandoffKey(key: string): FindingId | undefined {
  const parsed = parseId("finding", HANDOFF_KEY.exec(key)?.[1] ?? "");
  return parsed.ok ? parsed.value : undefined;
}
