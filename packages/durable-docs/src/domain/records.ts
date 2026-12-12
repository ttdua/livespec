import type { ChangeId, DocId, ProjectId } from "@livespec/contracts";

export const DOC_KINDS = [
  "capability",
  "requirement",
  "product",
  "constraints",
  "glossary-term",
  "decision",
] as const;

export type DocKind = (typeof DOC_KINDS)[number];

export type DocsErrorCode =
  | "invalid-op"
  | "spec-locked"
  | "spec-conflict"
  | "invalid-docs"
  | "not-found";

export type Scenario = {
  readonly name: string;
  readonly when: readonly string[];
  readonly then: readonly string[];
};

export type CapabilityContent = {
  readonly name: string;
  readonly purpose: string;
  readonly paths: readonly string[];
};

export type RequirementContent = {
  readonly capabilityId: DocId;
  readonly name: string;
  readonly text: string;
  readonly position: number;
  readonly scenarios: readonly Scenario[];
};

export type TextDocContent = { readonly text: string };

export type GlossaryTermContent = { readonly term: string; readonly definition: string };

export type DecisionContent = {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly status: "accepted" | "superseded";
  readonly supersededBy: DocId | null;
};

export type ContentOf<K extends DocKind> = {
  capability: CapabilityContent;
  requirement: RequirementContent;
  product: TextDocContent;
  constraints: TextDocContent;
  "glossary-term": GlossaryTermContent;
  decision: DecisionContent;
}[K];

export type DocItem = {
  [K in DocKind]: {
    readonly id: DocId;
    readonly kind: K;
    readonly version: number;
    readonly content: ContentOf<K>;
  };
}[DocKind];

/** Content accepted from callers. */
export type WriteContent<K extends DocKind> = K extends "requirement"
  ? Omit<RequirementContent, "position">
  : K extends "decision"
    ? Omit<DecisionContent, "number">
    : ContentOf<K>;

/** Content stored on an op (a decision add has no number yet). */
export type StoredContent<K extends DocKind> = K extends "decision"
  ? Omit<DecisionContent, "number"> & { readonly number?: number }
  : ContentOf<K>;

export type RequirementBase = { readonly itemId: DocId; readonly version: number };

export type DeltaOp = {
  readonly changeId: ChangeId;
  readonly projectId: ProjectId;
  readonly itemId: DocId;
  readonly kind: DocKind;
  readonly op: "add" | "change" | "remove";
  readonly baseVersion: number | null;
  readonly content: StoredContent<DocKind> | null;
  readonly requirementBases: readonly RequirementBase[] | null;
  readonly seq: number;
};

export type SpecLock = {
  readonly projectId: ProjectId;
  /** Item id, or "product" / "constraints". */
  readonly key: string;
  readonly scope: "item" | "capability";
  readonly capabilityId: DocId | null;
  readonly changeId: ChangeId;
};

export type Conflict = {
  readonly itemId: DocId;
  readonly kind: DocKind;
  readonly baseVersion: number;
  readonly currentVersion: number;
};

export type ItemVersion = {
  readonly itemId: DocId;
  readonly kind: DocKind;
  readonly version: number;
  readonly content: ContentOf<DocKind>;
  readonly removed: boolean;
  readonly changeId: ChangeId;
  readonly createdAt: Date;
};

export type SpecConcurrency = "lock" | "detect";
