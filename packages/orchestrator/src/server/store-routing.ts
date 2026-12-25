import type { Async } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import type { ChatMessage } from "../domain/message.ts";
import type { OrchestratorDeps } from "./deps.ts";
import type { ForwardRouting } from "./forward.ts";
import { nextEntry, redirectEntry, withIssues } from "./next-entry.ts";
import type { ServiceErrorCode } from "./ports.ts";
import { markRecordRouted, markRoutedFromLog } from "./routed-marker.ts";

type Named = Readonly<{
  reason: string;
  evidence: readonly string[];
  issues?: readonly number[] | undefined;
}>;

/** How the next routing of a message is stored: as its record, or as a redirect of `record`. */
export async function routingRequest(
  deps: OrchestratorDeps,
  record: RoutingRecord | undefined,
  { reason, evidence, issues }: Named,
): Promise<ForwardRouting> {
  if (record === undefined) {
    return withIssues({ reason, evidence, mode: "record" as const }, issues);
  }
  const next = await nextEntry(deps, record.current, issues);
  return { reason, evidence, mode: "redirect", ...next };
}

/** Stores `routing` as `request` says and marks the message routed. */
export async function storeRouting(
  deps: OrchestratorDeps,
  message: ChatMessage,
  request: ForwardRouting,
  routing: Readonly<Record<string, unknown>>,
): Async<RoutingRecord, ServiceErrorCode> {
  const stored =
    request.mode === "record"
      ? await deps.routing.record({
          projectId: message.projectId,
          messageId: message.id,
          routing: withIssues(routing, request.issues),
          reason: request.reason,
          evidence: request.evidence,
        })
      : await redirectEntry(deps, message.projectId, message.id, routing, request);
  if (stored.ok) await markRecordRouted(deps, stored.value);
  else if (stored.error.code === "already-routed") {
    await markRoutedFromLog(deps, message.projectId, [message.id]);
  }
  return stored;
}
