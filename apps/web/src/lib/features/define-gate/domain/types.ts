import type { DocKind } from "@livespec/durable-docs";
import type { TextDiff } from "#lib/features/references/domain.ts";

export type EntryMark = "new" | "changed" | "removed";

export type ScenarioCard = Readonly<{
  key: string;
  name: string;
  state: "same" | EntryMark;
  whenLines: readonly TextDiff[];
  thenLines: readonly TextDiff[];
  /** Comment target; only the first scenario of a name has one. */
  target?: string;
}>;

/** What one operation of the delta does to one item. */
export type SpecEntry = Readonly<{
  key: string;
  kind: DocKind;
  mark: EntryMark;
  title: TextDiff;
  fields: readonly Readonly<{ label: string; diff: TextDiff }>[];
  scenarios: readonly ScenarioCard[];
  /** Comment target; only a requirement has one. */
  target?: string;
  /** Names the item where a comment on it is listed. */
  label: string;
}>;

export type CapabilityGroup = Readonly<{
  key: string;
  name: string;
  /** The operation on the capability itself. */
  entry?: SpecEntry;
  requirements: readonly SpecEntry[];
}>;

export type SpecChanges = Readonly<{
  capabilities: readonly CapabilityGroup[];
  others: readonly SpecEntry[];
}>;

/**
 * A piece of a raw spec file, its references read as their labels. `referenceChanged` marks one
 * added line, without its newline, that reads as a removed one of any shown file but holds other
 * references, or none.
 */
export type RawBlock = Readonly<{ lines: TextDiff; referenceChanged: boolean }>;

export type RawSpecFile = Readonly<{ path: string; blocks: readonly RawBlock[] }>;

export type ShownDelta =
  | (SpecChanges & Readonly<{ kind: "shown"; files: readonly RawSpecFile[] }>)
  | Readonly<{ kind: "merged" }>
  | Readonly<{ kind: "empty" }>;

export type DocumentTexts = Readonly<
  Partial<Record<"problem" | "scope" | "outOfScope" | "design", string>>
>;

export type DefineGateView = Readonly<{
  requestId: string;
  projectId: string;
  /** The version of the request the content was read with. */
  version: string;
  contentVersion: string;
  document: DocumentTexts;
  /** The drafts changed after an unanswered gate was asked. */
  editedSinceAsked: boolean;
  /** The drafts changed after the gate was closed. */
  newerThanAnswer: boolean;
  delta: ShownDelta;
}>;
