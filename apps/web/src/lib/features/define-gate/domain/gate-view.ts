import { DOCUMENT_FIELDS, type Change, type ChangeDocument } from "@livespec/changes";
import type { DocItem, SpecDraft } from "@livespec/durable-docs";
import type { RequestView } from "@livespec/requests";
import { rawFiles } from "./raw-files.ts";
import { specChanges } from "./spec-entries.ts";
import type { DefineGateView, DocumentTexts, ShownDelta } from "./types.ts";

/** What the view of a gate is built from. */
export type GateSources = Readonly<{
  request: Pick<RequestView, "id" | "projectId" | "state" | "evidence">;
  change: Pick<Change, "state">;
  document: ChangeDocument | undefined;
  draft: SpecDraft | undefined;
  living: readonly DocItem[];
  /** The ids under which the drafts of the change are cited as evidence. */
  draftIds: readonly string[];
}>;

const writtenTexts = (document: ChangeDocument | undefined): DocumentTexts =>
  Object.fromEntries(
    DOCUMENT_FIELDS.flatMap((field) => {
      const text = document?.[field];
      return text === undefined ? [] : [[field, text]];
    }),
  );

/** When the gate was closed; `undefined` while it is open. */
function closedAt({ state }: GateSources["request"]): Date | undefined {
  if (state.stage === "open") return undefined;
  return state.stage === "answered" ? state.answer.at : state.at;
}

function editedSinceAsked({ request, draftIds }: GateSources): boolean {
  if (closedAt(request) !== undefined) return false;
  return request.evidence.some(
    ({ reference, status }) => status !== "current" && draftIds.includes(reference.id),
  );
}

function newerThanAnswer({ request, document, draft }: GateSources): boolean {
  const closed = closedAt(request);
  if (closed === undefined) return false;
  return [document, draft].some((edited) => edited !== undefined && edited.updatedAt > closed);
}

const isMerged = ({ state }: GateSources["change"]): boolean =>
  state.stage === "closed" && state.outcome.kind === "merged";

function shownDelta({ change, draft, living }: GateSources): ShownDelta {
  const ops = draft?.ops ?? [];
  const changes = specChanges(living, ops);
  if (changes.capabilities.length === 0 && changes.others.length === 0) {
    return { kind: isMerged(change) ? "merged" : "empty" };
  }
  return { kind: "shown", ...changes, files: rawFiles(living, ops) };
}

/** The view of a gate over what was read for it at `at`. */
export function gateView(
  sources: GateSources,
  at: Readonly<{ version: string; contentVersion: string }>,
): DefineGateView {
  const { request, document } = sources;
  return {
    requestId: request.id,
    projectId: request.projectId,
    ...at,
    document: writtenTexts(document),
    editedSinceAsked: editedSinceAsked(sources),
    newerThanAnswer: newerThanAnswer(sources),
    delta: shownDelta(sources),
  };
}
