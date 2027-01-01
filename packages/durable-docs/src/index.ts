export * from "./domain/records.ts";
export { decodeWrite, decodeStored } from "./decode/decode.ts";
export { applyDelta } from "./domain/apply-delta.ts";
export { compareCodePoints, normaliseText } from "./domain/text.ts";
export { render, type RenderedFile } from "./domain/render.ts";
export { slugify } from "./domain/slug.ts";
export { docItemTitle } from "./domain/title.ts";
export { locksFor, lockHolder, type WantedLock } from "./domain/locks.ts";
export { findConflicts, type CurrentVersions } from "./domain/conflicts.ts";
export {
  fixedSpecConcurrency,
  type DocsRepository,
  type DocsTx,
  type SpecConcurrencySource,
} from "./ports.ts";
export { docsMigrations, type DocsDb, type DocsTables } from "./store/schema.ts";
export { createDocsRepository } from "./store/docs-repository.ts";
export { validate, type ValidationCode, type ValidationIssue } from "./domain/validate.ts";
export {
  createDurableDocs,
  type ApplyResult,
  type DeltaWrite,
  type DurableDocs,
  type DurableDocsDeps,
  type OpenDelta,
  type SpecDraft,
} from "./services/durable-docs.ts";
export {
  applyDeltaInUnit,
  discardDeltaInUnit,
  docIssuesInUnit,
  draftInUnit,
  hasDeltaInUnit,
  livingInUnit,
  previewInUnit,
  writeDeltaInUnit,
  type DocsInUnitDeps,
  type DocsUnit,
} from "./services/in-unit.ts";
