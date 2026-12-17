import type { ChangeFact } from "../domain/change-fact.ts";
import type { Finding, FindingLocation } from "../domain/finding.ts";
import type { ReviewsServiceDeps } from "./deps.ts";
import { errorNameOf } from "./run-command.ts";

const locationText = (loc: FindingLocation): string =>
  loc.kind === "file"
    ? `${loc.path}${loc.line === undefined ? "" : `:${loc.line}`}`
    : `${loc.ref}${loc.version === undefined ? "" : ` (version ${loc.version})`}`;

/** The finding's content as plain text: title, severity, location, evidence and fix. */
export function findingText(finding: Finding): string {
  return [
    finding.title,
    `Severity: ${finding.severity}`,
    `Location: ${locationText(finding.location)}`,
    `Evidence: ${finding.evidence}`,
    `Suggested fix: ${finding.fix}`,
  ].join("\n");
}

function handoffText(finding: Finding): string {
  return [
    `Incoming finding from change ${finding.changeId}: ${findingText(finding)}`,
    `Reason: ${finding.disposition?.reason ?? ""}`,
  ].join("\n");
}

/**
 * Enqueues the handoff Input of a recorded disposition when the target's context Input is
 * already enqueued (D8). A failure is logged and never undoes the disposition.
 */
export async function handOff(
  deps: ReviewsServiceDeps,
  finding: Finding,
  target: ChangeFact | undefined,
): Promise<void> {
  if (target?.mainSession === undefined) return;
  try {
    if (!(await deps.handoff.contextDelivered(target.id))) return;
    await deps.handoff.enqueue({
      projectId: target.projectId,
      sessionId: target.mainSession,
      key: `finding:${finding.id}:handoff`,
      text: handoffText(finding),
    });
  } catch (error) {
    deps.logger.warn("reviews finding handoff not enqueued", {
      findingId: finding.id,
      changeId: target.id,
      code: "handoff-failed",
      errorName: errorNameOf(error),
    });
  }
}
