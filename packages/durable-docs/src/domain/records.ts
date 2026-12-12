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

export const DELTA_OPS = ["add", "change", "remove"] as const;
export type DeltaOpName = (typeof DELTA_OPS)[number];

export const LOCK_SCOPES = ["item", "capability"] as const;
export type LockScope = (typeof LOCK_SCOPES)[number];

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

type LivingContentMap = {
  capability: CapabilityContent;
  requirement: RequirementContent;
  product: TextDocContent;
  constraints: TextDocContent;
  "glossary-term": GlossaryTermContent;
  decision: DecisionContent;
};

/** Content accepted from callers: no `position`, no decision `number`. */
type WriteContentMap = Omit<LivingContentMap, "requirement" | "decision"> & {
  requirement: Omit<RequirementContent, "position">;
  decision: Omit<DecisionContent, "number">;
};

/** Content stored on an op (a decision add has no number yet). */
type StoredContentMap = Omit<LivingContentMap, "decision"> & {
  decision: Omit<DecisionContent, "number"> & { readonly number?: number };
};

export type ContentOf<K extends DocKind> = LivingContentMap[K];
export type WriteContent<K extends DocKind> = WriteContentMap[K];
export type StoredContent<K extends DocKind> = StoredContentMap[K];

/** A kind paired with its content: `kind` discriminates `content`. */
type TaggedMap<M extends Record<DocKind, unknown>> = {
  [K in DocKind]: { readonly kind: K; readonly content: M[K] };
};

export type WrittenContent = TaggedMap<WriteContentMap>[DocKind];
export type StoredTagged = TaggedMap<StoredContentMap>[DocKind];
export type VersionContent = TaggedMap<LivingContentMap>[DocKind];

/** A kind with no content, as on a remove op. */
export type NoContent = TaggedMap<Record<DocKind, null>>[DocKind];

/** A living item per kind; `ItemByKind[K]` keeps `kind` and `content` correlated for a generic `K`. */
export type ItemByKind = {
  [K in DocKind]: {
    readonly id: DocId;
    readonly kind: K;
    readonly version: number;
    readonly content: ContentOf<K>;
  };
};

export type DocItem = ItemByKind[DocKind];

export type RequirementBase = { readonly itemId: DocId; readonly version: number };

/** An op per kind; `OpByKind[K]` keeps `kind` and `content` correlated for a generic `K`. */
export type OpByKind = {
  [K in DocKind]: {
    readonly changeId: ChangeId;
    readonly projectId: ProjectId;
    readonly itemId: DocId;
    readonly kind: K;
    readonly op: DeltaOpName;
    readonly baseVersion: number | null;
    readonly content: StoredContent<K> | null;
    readonly requirementBases: readonly RequirementBase[] | null;
    readonly seq: number;
  };
};

export type DeltaOp = OpByKind[DocKind];

export type SpecLock = {
  readonly projectId: ProjectId;
  /** Item id, or "product" / "constraints". */
  readonly key: string;
  readonly scope: LockScope;
  readonly capabilityId: DocId | null;
  readonly changeId: ChangeId;
};

export type Conflict = {
  readonly itemId: DocId;
  readonly kind: DocKind;
  readonly baseVersion: number;
  readonly currentVersion: number;
};

/** A version about to be written, per kind. */
export type PlannedByKind = {
  [K in DocKind]: {
    readonly itemId: DocId;
    readonly kind: K;
    readonly version: number;
    readonly content: ContentOf<K>;
    readonly removed: boolean;
  };
};

export type PlannedVersion = PlannedByKind[DocKind];

/** A stored version per kind. */
export type VersionByKind = {
  [K in DocKind]: PlannedByKind[K] & { readonly changeId: ChangeId; readonly createdAt: Date };
};

export type ItemVersion = VersionByKind[DocKind];

export type SpecConcurrency = "lock" | "detect";
