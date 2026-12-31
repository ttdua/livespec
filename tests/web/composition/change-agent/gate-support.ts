import type { SessionId } from "@livespec/contracts";
import { changeDraftsOf } from "../../../../apps/web/src/lib/server/composition/change-agent/delta.ts";
import { call, callerOf, type AgentWorld } from "./support.ts";

export const GATE = { ask: "Approve the spec?", whyNow: "Define is done", ifLater: "It waits" };

/** A complete document and a valid delta of one glossary term. */
export async function writeDrafts(w: AgentWorld): Promise<void> {
  const drafts = changeDraftsOf(w.app);
  const document = await drafts.writeDocument(callerOf(w), { problem: "Bursts", scope: "api" });
  if (!document.ok) throw new Error(document.error.code);
  await addTerm(w, "Burst");
}

export async function addTerm(w: AgentWorld, term: string): Promise<void> {
  const edited = await changeDraftsOf(w.app).editDelta(callerOf(w), [
    { op: "add", kind: "glossary-term", content: { term, definition: `What ${term} means.` } },
  ]);
  if (!edited.ok || edited.value.refused.length > 0) throw new Error("term not added");
}

export async function requestedGate(w: AgentWorld, sessionId?: SessionId) {
  const result = await call(w, "request_gate", GATE, sessionId);
  if (result.outcome !== "ok") throw new Error(JSON.stringify(result));
  return JSON.parse(JSON.stringify(result.data)) as { requestId: string; round: number };
}
