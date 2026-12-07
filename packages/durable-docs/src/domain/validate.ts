import type { DocId } from "@livespec/contracts";
import { pathOf } from "./paths.ts";
import type { DocItem } from "./records.ts";
import { compareCodePoints } from "./text.ts";

export type ValidationCode =
  | "missing-normative-word"
  | "no-scenario"
  | "scenario-missing-when"
  | "scenario-missing-then"
  | "duplicate-requirement"
  | "empty-name"
  | "duplicate-capability"
  | "duplicate-term"
  | "empty-definition"
  | "duplicate-decision-number"
  | "missing-successor"
  | "duplicate-singleton"
  | "orphan-requirement";

export type ValidationIssue = {
  readonly code: ValidationCode;
  readonly severity: "error";
  readonly path: string;
  readonly itemId: DocId;
  readonly message: string;
};

const NORMATIVE = /\b(SHALL|MUST)\b/;
const blank = (s: string): boolean => s.trim() === "";

/** Checks living docs or living docs with a delta applied; sorted by path, code, item id. */
export function validate(docs: readonly DocItem[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const capabilities = new Map<DocId, string>();
  const decisionIds = new Set<DocId>();
  for (const d of docs) {
    if (d.kind === "capability") capabilities.set(d.id, d.content.name);
    if (d.kind === "decision") decisionIds.add(d.id);
  }

  const seenCapability = new Set<string>();
  const seenRequirement = new Set<string>();
  const seenTerm = new Set<string>();
  const seenNumber = new Set<number>();
  const seenSingleton = new Set<DocItem["kind"]>();

  const report = (item: DocItem, code: ValidationCode, message: string): void => {
    issues.push({
      code,
      severity: "error",
      path: pathOf(item, docs),
      itemId: item.id,
      message,
    });
  };

  for (const item of docs) {
    switch (item.kind) {
      case "capability": {
        const { name } = item.content;
        if (blank(name)) report(item, "empty-name", "capability name is empty");
        else if (seenCapability.has(name))
          report(item, "duplicate-capability", `capability name "${name}" is already used`);
        seenCapability.add(name);
        break;
      }
      case "requirement": {
        const { capabilityId, name, text, scenarios } = item.content;
        const owner = capabilities.get(capabilityId);
        if (owner === undefined)
          report(item, "orphan-requirement", `requirement "${name}" has no capability`);
        if (blank(name)) report(item, "empty-name", "requirement name is empty");
        const key = `${capabilityId}\u0000${name}`;
        if (seenRequirement.has(key))
          report(
            item,
            "duplicate-requirement",
            `requirement "${name}" is already used in capability "${owner ?? capabilityId}"`,
          );
        seenRequirement.add(key);
        if (!NORMATIVE.test(text))
          report(item, "missing-normative-word", `requirement "${name}" has no SHALL or MUST`);
        if (scenarios.length === 0)
          report(item, "no-scenario", `requirement "${name}" has no scenario`);
        if (scenarios.some((s) => s.when.every(blank)))
          report(item, "scenario-missing-when", `a scenario of "${name}" has no WHEN line`);
        if (scenarios.some((s) => s.then.every(blank)))
          report(item, "scenario-missing-then", `a scenario of "${name}" has no THEN line`);
        break;
      }
      case "glossary-term": {
        const { term, definition } = item.content;
        if (blank(term)) report(item, "empty-name", "glossary term is empty");
        else if (seenTerm.has(term.toLowerCase()))
          report(item, "duplicate-term", `glossary term "${term}" is already defined`);
        seenTerm.add(term.toLowerCase());
        if (blank(definition))
          report(item, "empty-definition", `glossary term "${term}" has no definition`);
        break;
      }
      case "product":
      case "constraints": {
        if (seenSingleton.has(item.kind))
          report(item, "duplicate-singleton", `more than one ${item.kind} item`);
        seenSingleton.add(item.kind);
        break;
      }
      case "decision": {
        const { number, title, status, supersededBy } = item.content;
        if (blank(title)) report(item, "empty-name", "decision title is empty");
        if (seenNumber.has(number))
          report(item, "duplicate-decision-number", `decision number ${number} is already used`);
        seenNumber.add(number);
        const successorOk =
          supersededBy !== null && supersededBy !== item.id && decisionIds.has(supersededBy);
        if (status === "superseded" && !successorOk)
          report(
            item,
            "missing-successor",
            `decision ${number} is superseded by no existing decision`,
          );
        break;
      }
    }
  }

  return issues.sort(
    (a, b) =>
      compareCodePoints(a.path, b.path) ||
      compareCodePoints(a.code, b.code) ||
      compareCodePoints(a.itemId, b.itemId),
  );
}
