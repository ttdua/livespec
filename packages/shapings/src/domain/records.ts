import { err, ok } from "@livespec/contracts";
import {
  advance,
  makeEvent,
  makeStep,
  noop,
  refuse,
  type Decision,
  type Facts,
} from "./decision.ts";
import { invalidShaping } from "./issues.ts";
import { checkRecording } from "./review-guard.ts";
import type { Finding, RelatedIssue, Shaping, ShapingSource } from "./shaping.ts";
import type { NewFinding } from "./validate-findings.ts";

const sourceKey = (s: ShapingSource): string =>
  s.kind === "issue"
    ? `issue\u0000${s.number}\u0000${s.version}`
    : s.kind === "message"
      ? `message\u0000${s.messageId}\u0000${s.version}`
      : `reference\u0000${s.ref}\u0000${s.version}`;

/** Sources not yet stored (same kind, ref and version), once each, in order. */
export function freshSources(
  stored: readonly ShapingSource[],
  sources: readonly ShapingSource[],
): readonly ShapingSource[] {
  const seen = new Set(stored.map(sourceKey));
  const out: ShapingSource[] = [];
  for (const s of sources) {
    const key = sourceKey(s);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

/** The findings as stored: numbered from `firstSeq`, in the Shaping's round. */
export const toFindings = (
  shaping: Shaping,
  findings: readonly NewFinding[],
  firstSeq: number,
  f: Facts,
): readonly Finding[] =>
  findings.map((n, i) => ({ ...n, seq: firstSeq + i, round: shaping.round, recordedAt: f.now }));

export function decideAddSources(
  shaping: Shaping,
  stored: readonly ShapingSource[],
  sources: readonly ShapingSource[],
  f: Facts,
): Decision {
  const { stage } = shaping.state;
  if (stage === "approved" || stage === "declined") {
    return refuse("shaping-closed", "the shaping is closed");
  }
  const fresh = freshSources(stored, sources);
  if (fresh.length === 0) return noop(shaping);
  const next = advance(shaping, f, {});
  return ok({
    shaping: next,
    steps: [makeStep(next, "sources-added", f, String(fresh.length))],
    events: [
      makeEvent(f, next, "shaping.step-recorded", { shapingId: next.id, step: "sources-added" }),
    ],
  });
}

export function decideRecordRelated(
  shaping: Shaping,
  issues: readonly RelatedIssue[],
  f: Facts,
): Decision {
  const guard = checkRecording(shaping);
  if (!guard.ok) return guard;
  const next = advance(shaping, f, {});
  return ok({
    shaping: next,
    steps: [makeStep(next, "related-issues-recorded", f, String(issues.length))],
    events: [
      makeEvent(f, next, "shaping.step-recorded", {
        shapingId: next.id,
        step: "related-issues-recorded",
      }),
    ],
  });
}

export function decideRecordFindings(
  shaping: Shaping,
  findings: readonly NewFinding[],
  f: Facts,
): Decision {
  const guard = checkRecording(shaping);
  if (!guard.ok) return guard;
  const next = advance(shaping, f, {});
  return ok({
    shaping: next,
    steps: [makeStep(next, "findings-recorded", f, String(findings.length))],
    events: [
      makeEvent(f, next, "shaping.step-recorded", {
        shapingId: next.id,
        step: "findings-recorded",
      }),
    ],
  });
}

export const MAX_PROGRESS_LENGTH = 200;

/** Progress is allowed in review, so it has its own state check (queued, closed refused). */
function checkProgressState(shaping: Shaping): Decision | undefined {
  const { stage } = shaping.state;
  if (stage === "queued") return refuse("shaping-queued", "the shaping is queued");
  if (stage !== "active") return refuse("shaping-closed", "the shaping is closed");
  return undefined;
}

const progressProblem = (trimmed: string): string | undefined =>
  trimmed === ""
    ? "must be a non-empty string"
    : /[\r\n]/.test(trimmed)
      ? "must be one line"
      : trimmed.length > MAX_PROGRESS_LENGTH
        ? `must be at most ${MAX_PROGRESS_LENGTH} characters`
        : undefined;

const invalidProgress = (message: string): Decision =>
  err(invalidShaping([{ path: "text", message }]));

/** One-line progress note an agent leaves on the timeline; allowed while the brief is in review. */
export function decideRecordProgress(shaping: Shaping, text: string, f: Facts): Decision {
  const refused = checkProgressState(shaping);
  if (refused !== undefined) return refused;
  const trimmed = text.trim();
  const problem = progressProblem(trimmed);
  if (problem !== undefined) return invalidProgress(problem);
  const next = advance(shaping, f, {});
  return ok({ shaping: next, steps: [makeStep(next, "progress", f, trimmed)], events: [] });
}
