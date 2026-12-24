export const REFERENCE_KINDS = [
  "change",
  "shaping",
  "capability",
  "requirement",
  "scenario",
  "unit",
  "request",
  "finding",
  "document",
  "issue",
  "pull-request",
  "session",
] as const;

export type ReferenceKind = (typeof REFERENCE_KINDS)[number];

/** Kinds that name an item of the forge. */
export const FORGE_ITEM_KINDS = [
  "issue",
  "pull-request",
] as const satisfies readonly ReferenceKind[];

export const KIND_PREFIXES: Readonly<Record<ReferenceKind, string>> = {
  change: "chg",
  shaping: "sh",
  capability: "cap",
  requirement: "req",
  scenario: "sc",
  unit: "u",
  request: "rq",
  finding: "f",
  document: "doc",
  issue: "is",
  "pull-request": "pr",
  session: "s",
};

const LOOKUP: ReadonlyMap<string, ReferenceKind> = new Map([
  ...REFERENCE_KINDS.map((k) => [k, k] as const),
  ...REFERENCE_KINDS.map((k) => [KIND_PREFIXES[k], k] as const),
]);

/** Resolves a full kind name or a prefix, case-insensitively. */
export function kindOf(nameOrPrefix: string): ReferenceKind | undefined {
  return LOOKUP.get(nameOrPrefix.toLowerCase());
}
