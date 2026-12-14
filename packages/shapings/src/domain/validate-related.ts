import { isOneOf, isRecord, type Result } from "@livespec/contracts";
import { finish, invalidShaping, issueNumber, joinPath, text, unknownFields } from "./issues.ts";
import type { InvalidShaping, RelatedIssue, ShapingIssue } from "./shaping.ts";

const STATES = ["open", "closed"] as const;

function oneRelated(raw: unknown, path: string, issues: ShapingIssue[]): RelatedIssue {
  const item = isRecord(raw) ? raw : {};
  if (!isRecord(raw)) issues.push({ path, message: "must be an object" });
  unknownFields(item, ["number", "title", "state", "reason"], path, issues);
  const number = issueNumber(item.number, joinPath(path, "number"), issues);
  const title = text(item.title, joinPath(path, "title"), issues);
  const reason = text(item.reason, joinPath(path, "reason"), issues);
  const state = item.state;
  if (!isOneOf(STATES, state)) {
    issues.push({ path: joinPath(path, "state"), message: "must be open or closed" });
    return { number, title, state: "open", reason };
  }
  return { number, title, state, reason };
}

/** A non-empty list of related issues; every problem is reported with a dotted path. */
export function validateRelated(raw: unknown): Result<readonly RelatedIssue[], InvalidShaping> {
  const issues: ShapingIssue[] = [];
  const out: RelatedIssue[] = [];
  if (!Array.isArray(raw) || raw.length === 0) {
    issues.push({ path: "issues", message: "must be a non-empty list of related issues" });
  } else {
    for (const [i, item] of raw.entries()) {
      out.push(oneRelated(item, joinPath("issues", i), issues));
    }
  }
  return finish(issues, out, invalidShaping);
}
