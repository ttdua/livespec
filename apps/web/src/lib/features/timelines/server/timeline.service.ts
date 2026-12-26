import { domainError, err, ok, type Async, type Logger } from "@livespec/contracts";
import type { PacksService, PinnedFlow } from "@livespec/packs";
import { errorName } from "@livespec/session-pool";
import type { DialogRef, ItemView } from "#lib/features/dialogs/domain.ts";
import { plainText } from "#lib/features/references/domain.ts";
import {
  changeBody,
  changeRows,
  expectedPhases,
  parseTimelineStepId,
  rowDetail,
  sessionBody,
  sessionLabel,
  shapingBody,
  shapingRowDetail,
  shapingRows,
  TIMELINE_STEP_KIND,
  type ChangeBody,
  type ChangeFacts,
  type RowDetail,
  type SessionBody,
  type ShapingBody,
  type TimelineRef,
  type TimelineView,
} from "../domain.ts";
import { createSessionReads, type SessionReads, type SessionReadsDeps } from "./session-reads.ts";
import {
  readChange,
  readChangeFacts,
  readChangeSurroundings,
  readRowExtras,
  readSession,
  readSessionSurroundings,
  readShaping,
  readShapingFacts,
  readShapingSurroundings,
  type TimelineFactsDeps,
} from "./timeline-facts.ts";

/**
 * Reads of the change, Shaping and session dialogs. Each makes a fixed number of module reads,
 * whatever the number of rows, units, reviews, requests and sessions, with two exceptions: the
 * detail of a phase row lists the Inputs once per main session the change had, and the item itself
 * is read a second time when an event arrives while it is read.
 */
export type TimelineService = SessionReads & {
  /** The dialog item of a change, Shaping or session; `null` when unknown or of another kind. */
  item(ref: DialogRef): Promise<ItemView | null>;
  /** The item's live version without loading its body; `null` when it is gone. */
  version(ref: DialogRef): Promise<string | null>;
  timeline(ref: TimelineRef): Async<TimelineView, "not-found">;
  /** The detail of one row, by its `timelineStepId`; `null` when unknown. */
  detail(id: string): Promise<ItemView<RowDetail> | null>;
};

export type TimelineServiceDeps = TimelineFactsDeps &
  SessionReadsDeps & { packs: Pick<PacksService, "flows">; logger: Logger };

const itemView = <B>(ref: DialogRef, title: string, version: string, body: B): ItemView<B> => ({
  ref,
  title,
  version,
  related: {},
  body,
});

async function changeItem(
  deps: TimelineFactsDeps,
  ref: DialogRef,
): Promise<ItemView<ChangeBody> | null> {
  const read = await readChangeFacts(deps, ref.id);
  if (read === undefined) return null;
  const { value: facts, version } = read;
  const surroundings = await readChangeSurroundings(deps, facts);
  const body = changeBody({ facts, ...surroundings });
  return { ...itemView(ref, facts.change.name, version, body), itemVersion: facts.change.version };
}

async function shapingItem(
  deps: TimelineFactsDeps,
  ref: DialogRef,
): Promise<ItemView<ShapingBody> | null> {
  const read = await readShaping(deps, ref.id);
  if (read === undefined) return null;
  const { value: detail, version } = read;
  const surroundings = await readShapingSurroundings(deps, detail);
  const body = shapingBody({ detail, ...surroundings });
  return {
    ...itemView(ref, plainText(detail.title), version, body),
    itemVersion: detail.referenceVersion,
  };
}

async function sessionItem(
  deps: TimelineFactsDeps,
  ref: DialogRef,
): Promise<ItemView<SessionBody> | null> {
  const read = await readSession(deps, ref.id);
  if (read === undefined) return null;
  const { value: session, version } = read;
  const { about, ...sources } = await readSessionSurroundings(deps, session);
  const label = sessionLabel(session, sources);
  return itemView(ref, label, version, sessionBody(session, label, about));
}

/** The flow the change is pinned to; one that cannot be read only costs the expected phases. */
async function readFlow(
  deps: TimelineServiceDeps,
  { id, state }: ChangeFacts["change"],
): Promise<PinnedFlow | undefined> {
  if (state.stage !== "started") return undefined;
  const { versionId } = state.pin;
  try {
    return (await deps.packs.flows([versionId])).find((flow) => flow.id === versionId);
  } catch (error) {
    deps.logger.warn("pinned flow unreadable", { "change.id": id, error: errorName(error) });
    return undefined;
  }
}

const notFound = () => err(domainError("not-found", "timeline not found"));

async function changeTimeline(
  deps: TimelineServiceDeps,
  id: string,
): Async<TimelineView, "not-found"> {
  const read = await readChangeFacts(deps, id);
  if (read === undefined) return notFound();
  const { value: facts, version } = read;
  const flow = await readFlow(deps, facts.change);
  return ok({ version, rows: changeRows(facts), expected: expectedPhases(flow, facts.change) });
}

async function shapingTimeline(
  deps: TimelineFactsDeps,
  id: string,
): Async<TimelineView, "not-found"> {
  const read = await readShapingFacts(deps, id);
  if (read === undefined) return notFound();
  const { detail, steps, requests } = read.value;
  return ok({ version: read.version, rows: shapingRows(detail, steps, requests), expected: [] });
}

type VersionedDetail = Readonly<{ version: string; body: RowDetail | undefined }>;

async function changeRowDetail(
  deps: TimelineFactsDeps,
  id: string,
  key: string,
): Promise<VersionedDetail | undefined> {
  const read = await readChangeFacts(deps, id);
  if (read === undefined) return undefined;
  const { value: facts, version } = read;
  return { version, body: rowDetail(key, facts, await readRowExtras(deps, facts, key)) };
}

async function shapingDetail(
  deps: TimelineFactsDeps,
  id: string,
  key: string,
): Promise<VersionedDetail | undefined> {
  const read = await readShapingFacts(deps, id);
  return read === undefined
    ? undefined
    : { version: read.version, body: shapingRowDetail(key, read.value) };
}

export function createTimelineService(deps: TimelineServiceDeps): TimelineService {
  return {
    ...createSessionReads(deps),
    async item(ref) {
      if (ref.kind === "change") return changeItem(deps, ref);
      if (ref.kind === "shaping") return shapingItem(deps, ref);
      return ref.kind === "session" ? sessionItem(deps, ref) : null;
    },
    async version({ kind, id }) {
      if (kind === "change") return (await readChange(deps, id))?.version ?? null;
      if (kind === "shaping") return (await readShaping(deps, id))?.version ?? null;
      return kind === "session" ? ((await readSession(deps, id))?.version ?? null) : null;
    },
    timeline: ({ kind, id }) =>
      kind === "change" ? changeTimeline(deps, id) : shapingTimeline(deps, id),
    async detail(id) {
      const step = parseTimelineStepId(id);
      if (step === undefined) return null;
      const { ref, key } = step;
      const read = await (ref.kind === "change" ? changeRowDetail : shapingDetail)(
        deps,
        ref.id,
        key,
      );
      if (read?.body === undefined) return null;
      return itemView({ kind: TIMELINE_STEP_KIND, id }, "Timeline step", read.version, read.body);
    },
  };
}
