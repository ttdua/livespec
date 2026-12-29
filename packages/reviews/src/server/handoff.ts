import type { ChangeId, FindingId } from "@livespec/contracts";
import type { NewEffect } from "@livespec/store";
import type { Finding, FindingLocation } from "../domain/finding.ts";
import type { ReviewsServiceDeps } from "./deps.ts";

export const HANDOFF_EFFECT = "reviews.handoff";

/** The change a disposition moved the finding to; `undefined` for every other disposition. */
export function targetChangeId(finding: Finding): ChangeId | undefined {
  const d = finding.disposition;
  return d?.kind === "moved-to-change" || d?.kind === "new-change" ? d.changeId : undefined;
}

/** The outbox effects that hand the moved ones of `findings` over; stored with their disposition. */
export const handoffEffects = (findings: readonly Finding[]): NewEffect[] =>
  findings
    .filter((f) => targetChangeId(f) !== undefined)
    .map((f) => ({
      kind: HANDOFF_EFFECT,
      idempotencyKey: handoffKey(f.id),
      payload: { findingId: f.id },
    }));

const handoffKey = (id: FindingId) => `finding:${id}:handoff`;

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

/** Whether the `Incoming findings` section of a context Input has the finding's own line. */
function listsFinding(context: string, finding: Finding): boolean {
  const start = context.indexOf("## Incoming findings");
  const line = `(from change ${finding.changeId}, ${finding.id}):`;
  return start !== -1 && context.includes(line, start);
}

/**
 * Enqueues the handoff Input of each of `findings`, moved to `changeId`, that the change's main
 * session holds neither in its context Input nor as a handoff (D10). Does nothing for a change
 * that is not started or whose main session has no context Input yet: the briefing calls this
 * after it stored one. A failing port rejects, and a later call completes the rest.
 */
export async function handOverFindings(
  deps: ReviewsServiceDeps,
  changeId: ChangeId,
  findings: readonly Finding[],
): Promise<void> {
  if (findings.length === 0) return;
  const target = await deps.changes.get(changeId);
  if (target?.stage !== "started") return;
  const held = await deps.handoff.held(changeId);
  if (held?.context === undefined) return;
  for (const finding of findings) {
    if (held.handoffs.has(finding.id) || listsFinding(held.context, finding)) continue;
    await deps.handoff.enqueue({
      projectId: target.projectId,
      sessionId: held.session,
      key: handoffKey(finding.id),
      text: handoffText(finding),
    });
  }
}
