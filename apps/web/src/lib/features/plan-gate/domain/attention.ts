import type { PlanIssue, PlanReason, Unit } from "@livespec/units";
import { plainText } from "#lib/features/references/domain.ts";
import { planRefusalText } from "#lib/features/requests/domain.ts";
import type { Attention } from "./types.ts";

export type AttentionSources = Readonly<{
  /** The issues of the checks the phase names. */
  issues: readonly PlanIssue[];
  reasons: readonly PlanReason[];
  units: readonly Pick<Unit, "id" | "name">[];
  /** The name of each requirement by id. */
  names: ReadonlyMap<string, string>;
}>;

const isSizeLimit = (code: PlanIssue["code"] | PlanReason["code"]): boolean =>
  code === "too-many-units" || code === "too-many-capabilities";

/** An invalid field names its unit and requirement by name, never by path or id. */
function invalidUnit({ message, subject }: PlanIssue, { units, names }: AttentionSources): string {
  const said = message
    .replace(/^[\w.]+: /, "")
    .replaceAll(/requirement "([^"]*)"/g, (_, id: string) => {
      const name = names.get(id);
      return name === undefined ? "requirement" : `requirement "${name}"`;
    });
  const unit = units.find(({ id }) => id === subject);
  return unit === undefined ? said : `${unit.name}: ${said}`;
}

function issueText(issue: PlanIssue, sources: AttentionSources): string {
  if (isSizeLimit(issue.code)) return `${issue.message}. Approving accepts it.`;
  return `${issue.code === "invalid-unit" ? invalidUnit(issue, sources) : issue.message}.`;
}

/**
 * Every issue and every reason to ask for the gate, in plain words, and why the plan cannot be
 * approved now. An exceeded size limit blocks nothing and is listed once, as its issue.
 */
export function attentionOf(
  sources: AttentionSources,
): Readonly<{ attention: readonly Attention[]; blocked?: string }> {
  const { issues, reasons } = sources;
  const failing = issues.filter(({ code }) => !isSizeLimit(code));
  const attention = [
    ...issues.map((issue) => ({
      text: plainText(issueText(issue, sources)),
      blocks: !isSizeLimit(issue.code),
    })),
    ...reasons
      .filter(({ code }) => !isSizeLimit(code))
      .map(({ message }) => ({
        text: `${message}. That is why the plan is shown to you.`,
        blocks: false,
      })),
  ];
  if (failing.length === 0) return { attention };
  return { attention, blocked: planRefusalText(failing.map(({ code }) => code)) };
}
