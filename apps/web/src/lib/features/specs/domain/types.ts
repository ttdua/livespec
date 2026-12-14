import type { DocKind, Scenario } from "@livespec/durable-docs";

export type SpecKind =
  | "spec-capability"
  | "spec-requirement"
  | "spec-product"
  | "spec-constraints"
  | "spec-term"
  | "spec-decision";

export const SPEC_KINDS: readonly SpecKind[] = [
  "spec-capability",
  "spec-requirement",
  "spec-product",
  "spec-constraints",
  "spec-term",
  "spec-decision",
];

export const docKindOf: Record<SpecKind, DocKind> = {
  "spec-capability": "capability",
  "spec-requirement": "requirement",
  "spec-product": "product",
  "spec-constraints": "constraints",
  "spec-term": "glossary-term",
  "spec-decision": "decision",
};

export type Badge = Readonly<{ changeId: string; name: string }>;

/** Row ids are `SpecDialogId`s. */
export type CapabilityRow = Readonly<{
  id: string;
  name: string;
  purpose: string;
  requirementCount: number;
  countLabel: string;
  badges: readonly Badge[];
}>;

export type TextRow = Readonly<{ id: string; firstLine: string; badges: readonly Badge[] }>;

export type TermRow = Readonly<{
  id: string;
  term: string;
  definition: string;
  badges: readonly Badge[];
}>;

export type DecisionRow = Readonly<{
  id: string;
  number: number;
  title: string;
  status: "accepted" | "superseded";
  successorNumber: number | null;
  badges: readonly Badge[];
}>;

export type SpecsView = Readonly<{
  projectId: string;
  /** `specsVersion` of the reads this view was built from. */
  version: string;
  capabilities: readonly CapabilityRow[];
  product: TextRow | null;
  constraints: TextRow | null;
  glossary: readonly TermRow[];
  decisions: readonly DecisionRow[];
}>;

export type HistoryEntry = Readonly<{
  itemId: string;
  itemTitle: string;
  version: number;
  changeName: string;
  removed: boolean;
  createdAt: string;
}>;

type Extras = { readonly badges: readonly Badge[]; readonly history: readonly HistoryEntry[] };

export type SpecItemBody = Extras &
  (
    | { readonly kind: "capability"; readonly purpose: string; readonly paths: readonly string[] }
    | {
        readonly kind: "requirement";
        readonly text: string;
        readonly scenarios: readonly Scenario[];
      }
    | { readonly kind: "product"; readonly text: string }
    | { readonly kind: "constraints"; readonly text: string }
    | { readonly kind: "glossary-term"; readonly definition: string }
    | {
        readonly kind: "decision";
        readonly number: number;
        readonly title: string;
        readonly body: string;
        readonly status: "accepted" | "superseded";
      }
  );
