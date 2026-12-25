import { ok, type Async, type ForgeErrorCode } from "@livespec/contracts";
import { pullText, type PullText } from "../domain/pull-text.ts";
import type { ShippingDeps } from "./deps.ts";
import { issueNumbersOf } from "./issues.ts";
import type { ForgeTarget, ShipChange } from "./ports.ts";

/**
 * The forge text of a change from its summary, delta and issues as they are now. The issues of a
 * change created by a Shaping are read from the forge; the text fails when that read does.
 */
export async function textOf(
  deps: Pick<ShippingDeps, "docs" | "issueLinks">,
  target: ForgeTarget,
  change: ShipChange,
): Async<PullText, ForgeErrorCode> {
  const deltaLines = await deps.docs.deltaLines(change.projectId, change.id);
  const links = await deps.issueLinks.linked(change.projectId);
  const issues = await issueNumbersOf(target, change, links.get(change.id) ?? []);
  if (!issues.ok) return issues;
  const { name, summary } = change;
  return ok(pullText({ name, summary, deltaLines, issues: issues.value }));
}
