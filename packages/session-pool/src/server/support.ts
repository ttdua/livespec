import { idOf, type SessionId } from "@livespec/contracts";
import type { OpenSessionRequest } from "./deps.ts";
import { PROJECT, type Bed } from "../testing/index.ts";

export const CHANGE = idOf("change", "change-1");

export function scoutRequest(over: Partial<OpenSessionRequest> = {}): OpenSessionRequest {
  return {
    projectId: PROJECT,
    subject: { kind: "change", id: CHANGE },
    role: "scout",
    cwd: "/work",
    work: { kind: "scout" },
    taskId: "task-1",
    ...over,
  };
}

export function mainRequest(over: Partial<OpenSessionRequest> = {}): OpenSessionRequest {
  return scoutRequest({
    role: "main",
    work: { kind: "main", phase: "build", areas: [], ui: false },
    generation: 1,
    taskId: "change:change-1",
    ...over,
  });
}

/** Polls until `predicate` holds, a bounded number of event-loop turns. */
export async function until(predicate: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (await predicate()) return;
    await Bun.sleep(5);
  }
  throw new Error("condition not reached");
}

export async function stateOf(bed: Bed, id: SessionId): Promise<string | undefined> {
  return (await bed.repo.find(id))?.state;
}

export async function openOk(bed: Bed, r: OpenSessionRequest): Promise<SessionId> {
  const opened = await bed.pool.open(r);
  if (!opened.ok) throw new Error(`open failed: ${opened.error.code}`);
  return opened.value;
}
