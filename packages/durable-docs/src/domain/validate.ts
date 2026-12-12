import type { DocId } from "@livespec/contracts";
import { pathOf } from "./paths.ts";
import type { DocItem, DocKind } from "./records.ts";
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

type Of<K extends DocKind> = Extract<DocItem, { kind: K }>;

type Seen = {
  readonly capabilities: Set<string>;
  readonly requirements: Set<string>;
  readonly terms: Set<string>;
  readonly numbers: Set<number>;
  readonly singletons: Set<DocKind>;
};

/** Shared state of one `validate` run. */
type Ctx = {
  readonly docs: readonly DocItem[];
  readonly capabilityNames: ReadonlyMap<DocId, string>;
  readonly decisionIds: ReadonlySet<DocId>;
  readonly seen: Seen;
  readonly issues: ValidationIssue[];
};

const NORMATIVE = /\b(SHALL|MUST)\b/;
const blank = (s: string): boolean => s.trim() === "";

function flag(ctx: Ctx, item: DocItem, code: ValidationCode, message: string): void {
  ctx.issues.push({
    code,
    severity: "error",
    path: pathOf(item, ctx.docs),
    itemId: item.id,
    message,
  });
}

function checkCapability(item: Of<"capability">, ctx: Ctx): void {
  const { name } = item.content;
  if (blank(name)) flag(ctx, item, "empty-name", "capability name is empty");
  else if (ctx.seen.capabilities.has(name))
    flag(ctx, item, "duplicate-capability", `capability name "${name}" is already used`);
  ctx.seen.capabilities.add(name);
}

function checkRequirement(item: Of<"requirement">, ctx: Ctx): void {
  const { capabilityId, name, text, scenarios } = item.content;
  const owner = ctx.capabilityNames.get(capabilityId);
  if (owner === undefined)
    flag(ctx, item, "orphan-requirement", `requirement "${name}" has no capability`);
  if (blank(name)) flag(ctx, item, "empty-name", "requirement name is empty");
  const key = `${capabilityId}\u0000${name}`;
  if (ctx.seen.requirements.has(key))
    flag(
      ctx,
      item,
      "duplicate-requirement",
      `requirement "${name}" is already used in capability "${owner ?? capabilityId}"`,
    );
  ctx.seen.requirements.add(key);
  if (!NORMATIVE.test(text))
    flag(ctx, item, "missing-normative-word", `requirement "${name}" has no SHALL or MUST`);
  if (scenarios.length === 0)
    flag(ctx, item, "no-scenario", `requirement "${name}" has no scenario`);
  for (const s of scenarios) {
    if (s.when.every(blank))
      flag(
        ctx,
        item,
        "scenario-missing-when",
        `scenario "${s.name}" of "${name}" has no WHEN line`,
      );
    if (s.then.every(blank))
      flag(
        ctx,
        item,
        "scenario-missing-then",
        `scenario "${s.name}" of "${name}" has no THEN line`,
      );
  }
}

function checkTerm(item: Of<"glossary-term">, ctx: Ctx): void {
  const { term, definition } = item.content;
  if (blank(term)) flag(ctx, item, "empty-name", "glossary term is empty");
  else if (ctx.seen.terms.has(term.toLowerCase()))
    flag(ctx, item, "duplicate-term", `glossary term "${term}" is already defined`);
  ctx.seen.terms.add(term.toLowerCase());
  if (blank(definition))
    flag(ctx, item, "empty-definition", `glossary term "${term}" has no definition`);
}

function checkSingleton(item: Of<"product"> | Of<"constraints">, ctx: Ctx): void {
  if (ctx.seen.singletons.has(item.kind))
    flag(ctx, item, "duplicate-singleton", `more than one ${item.kind} item`);
  ctx.seen.singletons.add(item.kind);
}

function checkDecision(item: Of<"decision">, ctx: Ctx): void {
  const { number, title, status, supersededBy } = item.content;
  if (blank(title)) flag(ctx, item, "empty-name", "decision title is empty");
  if (ctx.seen.numbers.has(number))
    flag(ctx, item, "duplicate-decision-number", `decision number ${number} is already used`);
  ctx.seen.numbers.add(number);
  // A self-reference counts as missing: a decision cannot be its own successor.
  const successorOk =
    supersededBy !== null && supersededBy !== item.id && ctx.decisionIds.has(supersededBy);
  if (status === "superseded" && !successorOk)
    flag(
      ctx,
      item,
      "missing-successor",
      `decision ${number} is superseded by no existing decision`,
    );
}

function checkItem(item: DocItem, ctx: Ctx): void {
  switch (item.kind) {
    case "capability":
      return checkCapability(item, ctx);
    case "requirement":
      return checkRequirement(item, ctx);
    case "glossary-term":
      return checkTerm(item, ctx);
    case "product":
    case "constraints":
      return checkSingleton(item, ctx);
    case "decision":
      return checkDecision(item, ctx);
  }
}

/** Checks living docs or living docs with a delta applied; sorted by path, code, item id. */
export function validate(docs: readonly DocItem[]): ValidationIssue[] {
  const capabilityNames = new Map<DocId, string>();
  const decisionIds = new Set<DocId>();
  for (const d of docs) {
    if (d.kind === "capability") capabilityNames.set(d.id, d.content.name);
    if (d.kind === "decision") decisionIds.add(d.id);
  }
  const ctx: Ctx = {
    docs,
    capabilityNames,
    decisionIds,
    seen: {
      capabilities: new Set(),
      requirements: new Set(),
      terms: new Set(),
      numbers: new Set(),
      singletons: new Set(),
    },
    issues: [],
  };
  for (const item of docs) checkItem(item, ctx);

  return ctx.issues.toSorted(
    (a, b) =>
      compareCodePoints(a.path, b.path) ||
      compareCodePoints(a.code, b.code) ||
      compareCodePoints(a.itemId, b.itemId),
  );
}
