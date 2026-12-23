import { parseId, type ChangeId, type ProjectId } from "@livespec/contracts";
import { asText } from "./as-text.ts";
import type { Routing } from "./values.ts";

/** Effect enqueued for every issue link added or removed; its handler reads the current state. */
export const ISSUE_LINK_EFFECT = "routing.issue-link";

export type IssueLinkPayload = {
  readonly projectId: ProjectId;
  readonly changeId: ChangeId;
  readonly issue: number;
};

export type Link = { readonly changeId: ChangeId; readonly issue: number };
export type LinkDiff = { readonly removed: readonly Link[]; readonly added: readonly Link[] };

export const isIssueNumber = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 1;

export function isIssueLinkPayload(raw: unknown): raw is IssueLinkPayload {
  if (typeof raw !== "object" || raw === null) return false;
  if (!("projectId" in raw && "changeId" in raw && "issue" in raw)) return false;
  return (
    parseId("project", asText(raw.projectId)).ok &&
    parseId("change", asText(raw.changeId)).ok &&
    isIssueNumber(raw.issue)
  );
}

/** The links a routing holds: one per named issue of an `attach`, none for other decisions. */
function linksOf(routing: Routing | undefined): readonly Link[] {
  if (routing?.decision !== "attach") return [];
  const { changeId, issues = [] } = routing;
  return changeId === undefined ? [] : issues.map((issue) => ({ changeId, issue }));
}

const without = (links: readonly Link[], others: readonly Link[]) =>
  links.filter((a) => !others.some((b) => a.changeId === b.changeId && a.issue === b.issue));

/** What replacing the routing `before` with `after` does to the links of a message. */
export function linkDiff(
  before: Routing | undefined,
  after: Routing,
  keepLinks: boolean,
): LinkDiff {
  const held = linksOf(before);
  const wanted = linksOf(after);
  return { removed: keepLinks ? [] : without(held, wanted), added: without(wanted, held) };
}
