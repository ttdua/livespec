import {
  deriveStatus,
  type Change,
  type ChangeRepository,
  type ChangesService,
  type PackFlows,
} from "@livespec/changes";
import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type GitPort,
  type ProjectId,
} from "@livespec/contracts";
import { TRANSFERABLE_STATES, type Input, type InputQueue } from "@livespec/inputs";
import type { PackRepository } from "@livespec/packs";
import { parseReference } from "@livespec/references";
import type { ReferenceSearch } from "@livespec/references/server";
import { changeBranch, changePath, type RepoWorkspace } from "@livespec/repo-git";
import {
  findingOfHandoffKey,
  type ChangeFact,
  type ChangeFacts,
  type ChangeHeads,
  type FixEvidence,
  type FollowUpWork,
  type HandoffInputs,
  type ReviewLimits,
  type ShapingFacts,
  type UnitFiles,
} from "@livespec/reviews";
import type { SessionView } from "@livespec/session-pool/server";
import type { ShapingsService } from "@livespec/shapings";
import type { Receipt, UnitRepository } from "@livespec/units";
import type { ChangeRefs } from "./change-refs.ts";
import type { MainSessionReader } from "./main-sessions-reader.ts";

const DEFAULT_REVIEW_ROUNDS = 3;

type StoredChange = Omit<Change, "context">;

/** Status without the board's dependency, rule and signal context; nothing reads it from `get`. */
const plainStatus = (change: Change): string =>
  deriveStatus(change, {
    dependencies: new Map(),
    dependencyBlock: "start",
    waitingForDeps: false,
    signals: [],
  }).status;

async function phaseOf(
  change: StoredChange,
  flows: Pick<PackFlows, "flow">,
): Promise<ChangeFact["phase"]> {
  const state = change.state;
  if (state.stage !== "started") return undefined;
  const { phaseId, kind, iteration } = state.phase;
  const flow = await flows.flow(state.pin.versionId);
  const checks = flow?.phases.find((p) => p.id === phaseId)?.checks ?? [];
  return { id: phaseId, kind, iteration, checks: [...checks] };
}

async function factOf(
  change: StoredChange,
  status: string,
  { flows, mains }: { flows: Pick<PackFlows, "flow">; mains: MainSessionReader },
): Promise<ChangeFact> {
  const state = change.state;
  const phase = await phaseOf(change, flows);
  const mainSession = state.stage === "started" ? await mains.current(change.id) : undefined;
  return {
    id: change.id,
    projectId: change.projectId,
    name: change.name,
    stage: state.stage,
    ...(state.stage === "closed" ? { closeOutcome: state.outcome.kind } : {}),
    ...(phase === undefined ? {} : { phase }),
    status,
    priority: change.priority,
    ...(mainSession === undefined ? {} : { mainSession }),
  };
}

/**
 * One change from the repository on the store, unknown once its project is removed; a project's changes with their board status
 * from the changes service, resolved on first use (the service depends on the reviews check).
 */
export function changeFactsOf(deps: {
  changes: Pick<ChangeRepository, "get">;
  listing: () => Pick<ChangesService, "listChanges">;
  flows: Pick<PackFlows, "flow">;
  mains: MainSessionReader;
  projects: { get(id: ProjectId): Promise<{ ok: boolean }> };
}): ChangeFacts {
  return {
    get: async (id) => {
      const change = await deps.changes.get(id);
      if (change === undefined || !(await deps.projects.get(change.projectId)).ok) return undefined;
      return factOf(change, plainStatus(change), deps);
    },
    ofProject: async (projectId) => {
      const rows = await deps.listing().listChanges(projectId);
      return Promise.all(rows.map((row) => factOf(row, row.status.status, deps)));
    },
  };
}

/** The change branch head through the repo workspace; a failure throws. */
export function changeHeadsOf(
  refs: ChangeRefs,
  workspace: Pick<RepoWorkspace, "resolveCommit">,
): ChangeHeads {
  return {
    head: async (changeId) => {
      const located = await refs(changeId);
      if (located === undefined) throw new Error(`change ${changeId} has no worktree`);
      const sha = await workspace.resolveCommit(located.ref, changeBranch(located.ref.change));
      if (!sha.ok) throw new Error(`head of change ${changeId}: ${sha.error.message}`);
      return sha.value;
    },
  };
}

/** Files of the change's units, plan order, dropped units excluded. */
export function unitFilesOf(units: Pick<UnitRepository, "units">): UnitFiles {
  return {
    of: async (changeId) =>
      (await units.units(changeId))
        .filter((u) => !u.dropped)
        .map((u) => ({ unitId: u.id, files: [...u.contract.files] })),
  };
}

const hasMergeCommit = (r: Receipt): boolean => r.merge !== undefined && "sha" in r.merge;

/** Unit heads of the change's green finish receipts with a merge commit. */
async function mergedUnitHeads(
  units: Pick<UnitRepository, "receipts">,
  changeId: ChangeId,
): Promise<readonly string[]> {
  const receipts = await units.receipts(changeId);
  return receipts
    .filter((r) => r.kind === "finish" && r.outcome === "green" && hasMergeCommit(r))
    .map((r) => r.sha);
}

const REF_WITHOUT_VERSION = /^(ref:[a-z-]+\/[^@\s]+)(?:@[1-9]\d*)?$/;

/** `ref:<kind>/<id>` with an optional `@<version>`; any other text is not a reference. */
function referenceOf(ref: string) {
  const base = REF_WITHOUT_VERSION.exec(ref)?.[1];
  if (base === undefined) return undefined;
  const parsed = parseReference(`${base}@1`);
  return parsed.ok ? parsed.value : undefined;
}

/**
 * Fix evidence: unit receipts from the units store and ancestry through git in the change
 * worktree (a failing git call verifies nothing); reference versions from the index.
 */
export function fixEvidenceOf(deps: {
  units: Pick<UnitRepository, "receipts">;
  refs: ChangeRefs;
  git: Pick<GitPort, "isAncestor">;
  search: Pick<ReferenceSearch, "resolve">;
}): FixEvidence {
  return {
    commitVerified: async (changeId, sha, after) => {
      const heads = await mergedUnitHeads(deps.units, changeId);
      const located = heads.length === 0 ? undefined : await deps.refs(changeId);
      if (located === undefined) return false;
      const dir = changePath(located.ref);
      // A commit is its own ancestor, so `sha === after` was already reviewed: not a fix.
      const reviewed = await deps.git.isAncestor(dir, sha, after);
      if (!reviewed.ok || reviewed.value) return false;
      for (const head of heads) {
        const covered = await deps.git.isAncestor(dir, sha, head);
        if (covered.ok && covered.value) return true;
      }
      return false;
    },
    refVersion: async (projectId: ProjectId, ref: string) => {
      const reference = referenceOf(ref);
      if (reference === undefined) return undefined;
      const resolved = await deps.search.resolve(projectId, reference);
      return resolved.status === "missing" ? undefined : resolved.item.version;
    },
  };
}

/** `loops.review_rounds` of the change's pinned pack version, or 3. */
export function reviewLimitsOf(
  changes: Pick<ChangeRepository, "get">,
  packs: Pick<PackRepository, "version">,
): ReviewLimits {
  return {
    reviewRounds: async (changeId) => {
      const change = await changes.get(changeId);
      const versionId = change?.state.stage === "started" ? change.state.pin.versionId : undefined;
      const manifest =
        versionId === undefined ? undefined : (await packs.version(versionId))?.manifest;
      return manifest?.loops["review_rounds"] ?? DEFAULT_REVIEW_ROUNDS;
    },
  };
}

/** A project's Shapings with their status and created changes, from the Shapings service. */
export function shapingFactsOf(
  shapings: () => Pick<ShapingsService, "listShapings">,
): ShapingFacts {
  return {
    ofProject: async (projectId) =>
      (await shapings().listShapings(projectId)).map((s) => ({
        id: s.id,
        title: s.title,
        status: s.status,
        changeIds: s.state.stage === "approved" ? s.state.outcome.created.map((c) => c.id) : [],
      })),
  };
}

type FollowUpCode = "unavailable" | "invalid";

/** A refusal is `invalid`; a throw (the module unreachable) is `unavailable`. */
async function followUp<T>(
  what: string,
  run: () => Async<{ id: T }, string>,
): Async<T, FollowUpCode> {
  try {
    const done = await run();
    return done.ok
      ? ok(done.value.id)
      : err(domainError("invalid", `${what} refused: ${done.error.code}`));
  } catch (error) {
    const name = error instanceof Error ? error.name : "unknown";
    return err(domainError("unavailable", `${what} failed: ${name}`));
  }
}

/** `ref:<kind>/<id>@<version>` as a Shaping `reference` source; `undefined` when it is not one. */
function referenceSource(ref: string, content: string) {
  const parsed = parseReference(ref);
  if (!parsed.ok) return undefined;
  const { kind, id, version } = parsed.value;
  return { kind: "reference", ref: `${kind}/${id}`, version: String(version), content };
}

/**
 * Follow-up changes and Shapings created by the user, idempotent by key; both services are
 * resolved on first use (the changes service depends on the reviews exit check).
 */
export function followUpWorkOf(deps: {
  changes: () => Pick<ChangesService, "create">;
  shapings: () => Pick<ShapingsService, "open">;
}): FollowUpWork {
  return {
    createChange: (req) =>
      followUp("follow-up change", () =>
        deps.changes().create(
          {
            projectId: req.projectId,
            base: req.name,
            priority: req.priority,
            dependsOn: req.dependsOn === undefined ? [] : [req.dependsOn],
            ...(req.followUpOf === undefined ? {} : { followUpOf: req.followUpOf }),
            context: { summary: req.summary, references: req.references, notes: [] },
            key: req.key,
          },
          "user",
        ),
      ),
    openShaping: async (req) => {
      const source = referenceSource(req.ref, req.content);
      if (source === undefined) return err(domainError("invalid", `not a reference: ${req.ref}`));
      return followUp("follow-up Shaping", () =>
        deps
          .shapings()
          .open(
            { projectId: req.projectId, title: req.title, sources: [source], key: req.key },
            "user",
          ),
      );
    },
  };
}

/** The pool's listing, as far as it names a change's main sessions. */
type MainSessionList = {
  listSessions(filter: {
    changeId: ChangeId;
  }): Promise<readonly Pick<SessionView, "id" | "role">[]>;
};

const isUnread = (input: Input): boolean => TRANSFERABLE_STATES.includes(input.state);

/**
 * Handoff Inputs through the Input queue. The main session holds its own Inputs and the unread ones
 * of the change's earlier main sessions, which are on their way to it; both are one read of the
 * Inputs. A context Input is one with the change's context key, or that key followed by a session id.
 */
export function handoffInputsOf(
  queue: Pick<InputQueue, "enqueue" | "list">,
  mains: MainSessionReader,
  pool: () => MainSessionList,
): HandoffInputs {
  return {
    held: async (changeId) => {
      const session = await mains.current(changeId);
      if (session === undefined) return undefined;
      const sessions = await pool().listSessions({ changeId });
      const earlier = sessions.filter((s) => s.role === "main" && s.id !== session);
      const stored = await queue.list({ sessionIds: [session, ...earlier.map((s) => s.id)] });
      const inputs = stored.filter((i) => i.sessionId === session || isUnread(i));
      const key = `change:${changeId}:context`;
      const contexts = inputs.filter((i) => `${i.idempotencyKey}:`.startsWith(`${key}:`));
      const handoffs = inputs.flatMap((i) => findingOfHandoffKey(i.idempotencyKey) ?? []);
      return {
        session,
        ...(contexts.length === 0 ? {} : { context: contexts.map((i) => i.text).join("\n\n") }),
        handoffs: new Set(handoffs),
      };
    },
    enqueue: async ({ projectId, sessionId, key, text }) => {
      const queued = await queue.enqueue({
        projectId,
        sessionId,
        class: "signal",
        text,
        idempotencyKey: key,
      });
      if (!queued.ok) throw new Error(`handoff ${key}: ${queued.error.code}`);
    },
  };
}
