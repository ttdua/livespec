import { phaseEntryKey, type ChangesService } from "@livespec/changes";
import { parseId, type ProjectId } from "@livespec/contracts";
import type { DocItem, DurableDocs } from "@livespec/durable-docs";
import { scenarioReferenceId } from "@livespec/durable-docs/server";
import type { FixLoopService } from "@livespec/fix-loop";
import type { InputQueue } from "@livespec/inputs";
import type { RequestsService } from "@livespec/requests";
import type { ReviewsService } from "@livespec/reviews";
import type { ScoutsService } from "@livespec/scouts";
import type { SessionPool, SessionView } from "@livespec/session-pool/server";
import type { ShapingDetail, ShapingSource, ShapingsService } from "@livespec/shapings";
import type { UnitsService } from "@livespec/units";
import { withPanelVersion } from "#lib/features/dialogs/domain.ts";
import {
  parseRowKey,
  referencesSpecItem,
  type ChangeFacts,
  type RowExtras,
  type ShapingFacts,
} from "../domain.ts";
import type { TimelineStamps } from "./timeline-stamps.ts";

export type TimelineFactsDeps = {
  changes: Pick<ChangesService, "get" | "timeline" | "listChanges">;
  shapings: Pick<ShapingsService, "get" | "timeline" | "listShapings" | "changeIssues">;
  units: Pick<UnitsService, "listUnits">;
  reviews: Pick<ReviewsService, "listFindings">;
  fixLoop: Pick<FixLoopService, "attempts">;
  requests: Pick<RequestsService, "listByItem">;
  docs: Pick<DurableDocs, "delta" | "living">;
  pool: Pick<SessionPool, "session" | "listSessions">;
  scouts: Pick<ScoutsService, "listBySubject">;
  inputs: Pick<InputQueue, "list">;
  stamps: Pick<TimelineStamps, "change" | "shaping" | "session" | "activity" | "watch">;
};

/** `value` with the live version of its item, which is never newer than the value. */
type Versioned<T> = Readonly<{ value: T; version: string }>;

/**
 * Reads an item with its version. The stamp needs the item's project, so the first read comes
 * before it; an event in between would pair the old item with the new version, and the dialog
 * would keep it. The item is then read once more, after its stamp.
 */
async function readVersioned<T>(
  stamps: Pick<TimelineStamps, "watch">,
  ref: Readonly<{ kind: string; id: string }>,
  read: () => Promise<T | undefined>,
  versionOf: (value: T) => string,
): Promise<Versioned<T> | undefined> {
  const events = { count: 0 };
  const release = stamps.watch(ref, () => {
    events.count += 1;
  });
  try {
    const first = await read();
    if (first === undefined) return undefined;
    const version = versionOf(first);
    const value = events.count === 0 ? first : await read();
    return value === undefined ? undefined : { value, version };
  } finally {
    release();
  }
}

export function readChange(deps: TimelineFactsDeps, raw: string) {
  const id = parseId("change", raw);
  if (!id.ok) return Promise.resolve(undefined);
  return readVersioned(
    deps.stamps,
    { kind: "change", id: raw },
    async () => {
      const found = await deps.changes.get(id.value);
      return found.ok ? found.value : undefined;
    },
    (change) => deps.stamps.change(change.id, change.projectId),
  );
}

export function readShaping(deps: TimelineFactsDeps, raw: string) {
  const id = parseId("shaping", raw);
  if (!id.ok) return Promise.resolve(undefined);
  return readVersioned(
    deps.stamps,
    { kind: "shaping", id: raw },
    async () => {
      const found = await deps.shapings.get(id.value);
      return found.ok ? found.value : undefined;
    },
    (shaping) => deps.stamps.shaping(shaping.id, shaping.projectId),
  );
}

export function readSession(deps: TimelineFactsDeps, raw: string) {
  const id = parseId("session", raw);
  if (!id.ok) return Promise.resolve(undefined);
  return readVersioned(
    deps.stamps,
    { kind: "session", id: raw },
    () => deps.pool.session(id.value),
    ({ id: sessionId, projectId }) =>
      withPanelVersion(deps.stamps.session(sessionId, projectId), deps.stamps.activity(sessionId)),
  );
}

export async function readChangeFacts(
  deps: TimelineFactsDeps,
  raw: string,
): Promise<Versioned<ChangeFacts> | undefined> {
  const read = await readChange(deps, raw);
  if (read === undefined) return undefined;
  const { value: change, version } = read;
  const [steps, units, rounds, requests, attempts, sessions] = await Promise.all([
    deps.changes.timeline(change.id),
    deps.units.listUnits(change.id),
    deps.reviews.listFindings(change.id),
    deps.requests.listByItem(change.projectId, { kind: "change", changeId: change.id }),
    deps.fixLoop.attempts(change.id),
    deps.pool.listSessions({ changeId: change.id }),
  ]);
  return { value: { change, steps, units, rounds, requests, attempts, sessions }, version };
}

export async function readShapingFacts(
  deps: TimelineFactsDeps,
  raw: string,
): Promise<Versioned<ShapingFacts> | undefined> {
  const read = await readShaping(deps, raw);
  if (read === undefined) return undefined;
  const { value: detail, version } = read;
  const [steps, requests] = await Promise.all([
    deps.shapings.timeline(detail.id),
    deps.requests.listByItem(detail.projectId, { kind: "shaping", shapingId: detail.id }),
  ]);
  return { value: { detail, steps, requests }, version };
}

/** What the related groups of a change need beyond its timeline. */
export async function readChangeSurroundings(deps: TimelineFactsDeps, facts: ChangeFacts) {
  const { id, projectId, shapingId } = facts.change;
  const [surveys, delta, living, issues, shapings, changes] = await Promise.all([
    deps.scouts.listBySubject({ kind: "change", changeId: id }),
    deps.docs.delta(id),
    deps.docs.living(projectId),
    deps.shapings.changeIssues(projectId),
    deps.shapings.listShapings(projectId),
    deps.changes.listChanges(projectId),
  ]);
  return {
    sessions: facts.sessions,
    surveys,
    delta,
    living,
    issues: issues.get(id) ?? [],
    shaping: shapings.find((s) => s.id === shapingId),
    changes,
  };
}

/** Names of the living scenarios by reference id, blank names left out; empty when no source names one. */
function scenarioNamesOf(
  sources: readonly ShapingSource[],
  living: readonly DocItem[],
): ReadonlyMap<string, string> {
  if (!sources.some((s) => s.kind === "reference" && s.ref.startsWith("scenario/"))) {
    return new Map();
  }
  const scenarios = living.flatMap((item) =>
    item.kind === "requirement"
      ? item.content.scenarios
          .filter(({ name }) => name.trim() !== "")
          .map(({ name }) => [scenarioReferenceId(item.id, name), name] as const)
      : [],
  );
  return new Map(scenarios);
}

/** What the related groups of a Shaping need beyond the Shaping. */
export async function readShapingSurroundings(
  deps: TimelineFactsDeps,
  { id, projectId, sources }: Pick<ShapingDetail, "id" | "projectId" | "sources">,
) {
  const [sessions, surveys, changes, living] = await Promise.all([
    deps.pool.listSessions({ shapingId: id }),
    deps.scouts.listBySubject({ kind: "shaping", shapingId: id }),
    deps.changes.listChanges(projectId),
    referencesSpecItem(sources) ? deps.docs.living(projectId) : [],
  ]);
  return { sessions, surveys, changes, living, scenarioNames: scenarioNamesOf(sources, living) };
}

/** What names a session (its unit or scout task) and the change or Shaping it works for. */
export async function readSessionSurroundings(
  deps: TimelineFactsDeps,
  { subject, projectId }: SessionView,
) {
  if (subject.kind === "shaping") {
    const [surveys, shaping] = await Promise.all([
      deps.scouts.listBySubject({ kind: "shaping", shapingId: subject.id }),
      deps.shapings.get(subject.id),
    ]);
    const about = shaping.ok
      ? { title: shaping.value.title, state: shaping.value.status }
      : { title: "Shaping", state: "" };
    return { surveys, units: [], rounds: [], attempts: [], sessions: [], about };
  }
  const [surveys, { units }, rounds, attempts, sessions, changes] = await Promise.all([
    deps.scouts.listBySubject({ kind: "change", changeId: subject.id }),
    deps.units.listUnits(subject.id),
    deps.reviews.listFindings(subject.id),
    deps.fixLoop.attempts(subject.id),
    deps.pool.listSessions({ changeId: subject.id }),
    deps.changes.listChanges(projectId),
  ]);
  const change = changes.find((c) => c.id === subject.id);
  const about = { title: change?.name ?? "Change", state: change?.status.status ?? "" };
  return { surveys, units, rounds, attempts, sessions, about };
}

const NO_EXTRAS: RowExtras = { inputs: [], delta: [], living: [], names: new Map() };

/** One read per main session the change had: a phase entry stays with the session that got it. */
async function readMainInputs(
  deps: TimelineFactsDeps,
  sessions: ChangeFacts["sessions"],
): Promise<RowExtras["inputs"]> {
  const mains = sessions.filter((s) => s.role === "main");
  return (await Promise.all(mains.map((s) => deps.inputs.list({ sessionId: s.id })))).flat();
}

async function readSpecDocs(
  deps: TimelineFactsDeps,
  change: Readonly<{ id: ChangeFacts["change"]["id"]; projectId: ProjectId }>,
): Promise<Pick<RowExtras, "delta" | "living">> {
  const [delta, living] = await Promise.all([
    deps.docs.delta(change.id),
    deps.docs.living(change.projectId),
  ]);
  return { delta, living };
}

/** What the detail of one row needs beyond the timeline; only what that row shows is read. */
export async function readRowExtras(
  deps: TimelineFactsDeps,
  { change, steps, sessions }: ChangeFacts,
  rawKey: string,
): Promise<RowExtras> {
  const key = parseRowKey(rawKey);
  const step = key?.kind === "step" ? steps.find((s) => s.seq === key.seq) : undefined;
  if (step?.kind === "dependency-wait") {
    const changes = await deps.changes.listChanges(change.projectId);
    return { ...NO_EXTRAS, names: new Map(changes.map((c) => [c.id, c.name])) };
  }
  if (step?.phaseId === undefined) return NO_EXTRAS;
  const { phaseId, iteration = 1 } = step;
  const [inputs, docs] = await Promise.all([
    readMainInputs(deps, sessions),
    step.phaseKind === "specify" ? readSpecDocs(deps, change) : undefined,
  ]);
  const entryKey = phaseEntryKey(change.id, { phaseId, iteration });
  return { ...NO_EXTRAS, entryKey, inputs, ...docs };
}
