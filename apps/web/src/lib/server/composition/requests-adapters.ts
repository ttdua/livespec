import {
  sqliteChangeRepositories,
  type Change,
  type ChangeRepository,
  type ChangeUnit,
  type GateStatus,
  type StatusReason,
  type StatusSignalSource,
  type StuckRaiser,
  type StuckRequests,
} from "@livespec/changes";
import { ok, parseId, type ChangeId, type Clock, type ProjectId } from "@livespec/contracts";
import type { InputQueue } from "@livespec/inputs";
import type { SessionPool } from "@livespec/session-pool/server";
import type { ForgeItemsService } from "@livespec/forge-items";
import { forgeItemOf, type Reference } from "@livespec/references";
import type { ReferenceSearch } from "@livespec/references/server";
import {
  raiseIterationStuckInUnit,
  type AnswerDrafts,
  type EvidenceResolution,
  type EvidenceResolver,
  type InUnitDeps,
  type MainSessionOf,
  type RequestInputs,
  type RequestOrigin,
  type RequestQueries,
} from "@livespec/requests";
import { transact } from "@livespec/store";
import type { DialogDrafts } from "#lib/features/dialogs/server/drafts.repository.ts";
import type { AppUnit } from "./shapings-adapters.ts";
import type { Store } from "./tokens.ts";

/** `change` references against the stored changes of the project; others `missing`. */
async function resolveChanges(
  changes: Pick<ChangeRepository, "byIds">,
  projectId: ProjectId,
  refs: readonly Reference[],
): Promise<readonly EvidenceResolution[]> {
  const ids: ChangeId[] = [];
  for (const ref of refs) {
    const id = parseId("change", ref.id);
    if (id.ok) ids.push(id.value);
  }
  const stored = new Map<string, number>(
    (ids.length === 0 ? [] : await changes.byIds(ids))
      .filter((c) => c.projectId === projectId)
      .map((c) => [c.id, c.version]),
  );
  return refs.map((reference) => {
    const version = stored.get(reference.id);
    if (version === undefined) return { reference, status: "missing" };
    const status = version === reference.version ? "current" : "changed";
    return { reference, status, currentVersion: version };
  });
}

/** Loads the issues and pull requests in one call; returns the references of the unread ones. */
async function loadForgeItems(
  forgeItems: Pick<ForgeItemsService, "load">,
  projectId: ProjectId,
  refs: readonly Reference[],
): Promise<readonly Reference[]> {
  const cited = refs.flatMap((reference) => {
    const item = forgeItemOf(reference);
    return item === undefined ? [] : [{ reference, item }];
  });
  if (cited.length === 0) return [];
  const answers = await forgeItems.load(
    projectId,
    cited.map((c) => c.item),
    "if-old",
  );
  return cited.filter((_, i) => answers[i]?.status === "unread").map((c) => c.reference);
}

/**
 * Change references through the changes repository (one `byIds`), every other kind through the
 * reference index (one `resolveMany`); results in input order. Loading reads issues and pull
 * requests only.
 */
export function evidenceResolverOf(
  changes: Pick<ChangeRepository, "byIds">,
  search: Pick<ReferenceSearch, "resolveMany">,
  forgeItems: Pick<ForgeItemsService, "load">,
): EvidenceResolver {
  return {
    load: (projectId, refs) => loadForgeItems(forgeItems, projectId, refs),
    resolveMany: async (projectId, refs) => {
      const changeRefs = refs.filter((r) => r.kind === "change");
      const otherRefs = refs.filter((r) => r.kind !== "change");
      const [fromChanges, fromIndex] = await Promise.all([
        changeRefs.length === 0 ? [] : resolveChanges(changes, projectId, changeRefs),
        otherRefs.length === 0 ? [] : search.resolveMany(projectId, otherRefs),
      ]);
      let c = 0;
      let o = 0;
      return refs.map((reference): EvidenceResolution => {
        if (reference.kind === "change") {
          const resolved = fromChanges[c++];
          if (resolved === undefined) throw new Error("change resolution missing");
          return resolved;
        }
        const resolved = fromIndex[o++];
        if (resolved === undefined) throw new Error("reference resolution missing");
        return resolved.status === "missing"
          ? { reference, status: "missing" }
          : { reference, status: resolved.status, currentVersion: resolved.item.version };
      });
    },
  };
}

/** Inputs with a trigger go through the session pool (effort milestone); others stay on the queue. */
export function requestInputsOf(
  queue: Pick<InputQueue, "enqueue">,
  pool: () => Pick<SessionPool, "enqueue">,
): RequestInputs {
  return {
    enqueue: async (req) => {
      const input = {
        projectId: req.projectId,
        class: req.class,
        text: req.text,
        idempotencyKey: req.key,
      };
      const queued =
        req.trigger === undefined
          ? await queue.enqueue({ ...input, sessionId: req.sessionId })
          : await pool().enqueue(req.sessionId, input, req.trigger, { delivery: "background" });
      return queued.ok ? ok(undefined) : queued;
    },
  };
}

/** The change's stored main session, read through the repository, never the changes service. */
export function mainSessionOf(changes: Pick<ChangeRepository, "get">): Pick<MainSessionOf, "of"> {
  return {
    of: async (changeId) => {
      const change = await changes.get(changeId);
      return change?.state.stage === "started" ? change.state.mainSession : undefined;
    },
  };
}

export function answerDraftsOf(drafts: Pick<DialogDrafts, "clear">): AnswerDrafts {
  return { clear: (key) => drafts.clear(key) };
}

export function gateStatusOf(
  queries: Pick<RequestQueries, "gateApproved" | "gateRequested">,
): GateStatus {
  return {
    approved: (changeId, phaseId, iteration) => queries.gateApproved(changeId, phaseId, iteration),
    escalated: (changeId, phaseId, iteration) =>
      queries.gateRequested(changeId, phaseId, iteration),
  };
}

/** The current phase of a started change as the request origin; empty otherwise. */
function originOf(change: Change): RequestOrigin {
  if (change.state.stage !== "started") return {};
  const { phaseId, kind, iteration } = change.state.phase;
  return { phaseId, phaseKind: kind, iteration };
}

/** The stored change, read through `unit`. */
export const changeIn = (unit: ChangeUnit, id: ChangeId) =>
  sqliteChangeRepositories(unit.trx).get(id);

/** Reads the change and its version through the unit, as the cited evidence. */
async function raiseForChange(
  requests: InUnitDeps,
  unit: AppUnit,
  req: Parameters<StuckRaiser["raise"]>[0],
) {
  const change = await changeIn(unit, req.changeId);
  if (change === undefined) throw new Error(`stuck request of unknown change ${req.changeId}`);
  return raiseIterationStuckInUnit(requests, unit, {
    projectId: change.projectId,
    changeId: change.id,
    changeVersion: change.version,
    origin: originOf(change),
    iterations: req.iterations,
    reason: req.reason,
  });
}

/** Stuck requests of the iterations cap, raised in one transaction of the app database. */
export function stuckRequestsOf(deps: {
  store: Store;
  clock: Clock;
  requests: InUnitDeps;
  queries: Pick<RequestQueries, "stuckAnswer">;
}): StuckRequests {
  return {
    transact: (work) =>
      transact(deps.store, deps.clock, (uow: AppUnit) =>
        work(uow, { raise: (req) => raiseForChange(deps.requests, uow, req) }),
      ),
    answer: ({ changeId, id }) => deps.queries.stuckAnswer(changeId, id),
  };
}

/** `open-request` with the ask as detail, per open blocking request of a change. */
export function openRequestSignalsOf(
  queries: Pick<RequestQueries, "openBlockingByChange">,
): StatusSignalSource {
  return {
    signals: async (projectId) => {
      const byChange = await queries.openBlockingByChange(projectId);
      const out = new Map<ChangeId, readonly StatusReason[]>();
      for (const [changeId, open] of byChange) {
        out.set(
          changeId,
          open.map((r) => ({ code: "open-request", detail: r.ask })),
        );
      }
      return out;
    },
  };
}
