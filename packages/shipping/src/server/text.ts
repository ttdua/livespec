import { pullText, type PullText } from "../domain/pull-text.ts";
import type { ShippingDeps } from "./deps.ts";
import type { ShipChange } from "./ports.ts";

/** The forge text of a change from its summary, delta and linked issues as they are now. */
export async function textOf(
  deps: Pick<ShippingDeps, "docs" | "issueLinks">,
  change: ShipChange,
): Promise<PullText> {
  const deltaLines = await deps.docs.deltaLines(change.projectId, change.id);
  const links = await deps.issueLinks.linked(change.projectId);
  const { name, summary } = change;
  return pullText({ name, summary, deltaLines, issues: links.get(change.id) ?? [] });
}
