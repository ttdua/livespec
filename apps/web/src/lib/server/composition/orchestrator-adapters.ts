import {
  appendContextInUnit,
  stagesInUnit,
  type ChangeErrorCode,
  type ChangesService,
  type ChangesServiceDeps,
} from "@livespec/changes";
import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type DomainError,
  type ProjectId,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import {
  recordInUnit,
  redirectInUnit,
  type RoutingDeps,
  type RoutingErrorCode,
  type RoutingRecord,
} from "@livespec/inputs";
import type { StatusReader } from "@livespec/mcp";
import type {
  ChangesPort,
  OrchestratorService,
  ProjectsPort,
  RequestsPort,
  RoutingStep,
  ShapingsPort,
} from "@livespec/orchestrator";
import type { ProjectService } from "@livespec/projects";
import type { RequestsService } from "@livespec/requests";
import type { ShapingsService } from "@livespec/shapings";
import { transact } from "@livespec/store";
import type { AppUnit } from "./shapings-adapters.ts";
import type { Store } from "./tokens.ts";

type AppendRouteCode = ChangeErrorCode | RoutingErrorCode;

/** Thrown inside the unit when the routing is refused, so the context append rolls back with it. */
class RoutingRefused extends Error {
  constructor(readonly error: DomainError<RoutingErrorCode>) {
    super(error.message);
  }
}

export type ChangesPortDeps = Readonly<{
  store: Store;
  changes: ChangesService;
  changesDeps: ChangesServiceDeps;
  routingDeps: RoutingDeps;
}>;

/** The routing step inside `unit`; a refusal throws {@link RoutingRefused}. */
async function routeInUnit(
  deps: RoutingDeps,
  unit: AppUnit,
  projectId: ProjectId,
  step: RoutingStep,
): Promise<RoutingRecord> {
  const stored =
    step.kind === "record"
      ? await recordInUnit(deps, unit, step.raw)
      : await redirectInUnit(deps, unit, projectId, step.messageId, step.raw, {
          keepLinks: step.keepLinks ?? false,
        });
  if (!stored.ok) throw new RoutingRefused(stored.error);
  return stored.value;
}

/**
 * Appends `note` to a change of `projectId` and stores the routing in one app-store unit; the
 * events of both are published after commit. A refused routing rolls the append back.
 */
async function appendContextAndRoute(
  deps: ChangesPortDeps,
  input: Parameters<ChangesPort["appendContextAndRoute"]>[0],
): Async<RoutingRecord, AppendRouteCode> {
  const { projectId, changeId, note, routing } = input;
  try {
    const { value, events } = await transact(
      deps.store,
      deps.changesDeps.clock,
      async (unit: AppUnit): Async<RoutingRecord, AppendRouteCode> => {
        const stage = (await stagesInUnit(deps.changesDeps, unit, projectId, [changeId])).get(
          changeId,
        );
        if (stage === undefined || stage === "missing") return changeNotFound(changeId);
        const appended = await appendContextInUnit(deps.changesDeps, unit, changeId, note, "user");
        if (!appended.ok) return appended;
        return ok(await routeInUnit(deps.routingDeps, unit, projectId, routing));
      },
    );
    await publishAfterCommit(deps.changesDeps.bus, events, deps.changesDeps.logger);
    return value;
  } catch (error) {
    if (error instanceof RoutingRefused) return err(error.error);
    throw error;
  }
}

const changeNotFound = (changeId: ChangeId) =>
  err(domainError("change-not-found", `change ${changeId} not found`, { changeId }));

/** The orchestrator's changes: commands act for the user; the open list skips closed changes. */
export function changesPortOf(deps: ChangesPortDeps): ChangesPort {
  const { changes } = deps;
  return {
    get: async (id) => {
      const found = await changes.get(id);
      return found.ok ? found.value : undefined;
    },
    mainSession: (id) => changes.mainSession(id),
    ensureMainSession: (id) => changes.ensureMainSession(id),
    appendContextAndRoute: (input) => appendContextAndRoute(deps, input),
    command: (id, action, actor) => changes[action](id, actor),
    setPriority: (id, priority) => changes.setPriority(id, priority, "user"),
    listOpen: async (projectId) =>
      (await changes.listOpenChanges(projectId)).map((row) => ({
        id: row.id,
        title: row.name,
        status: row.status.status,
        openedAt: row.createdAt,
      })),
    listClosedSince: (projectId, since) => changes.listClosedSince(projectId, since),
  };
}

/** The orchestrator's Shapings, acting as the application; the open list skips approved and declined ones. */
export function shapingsPortOf(shapings: ShapingsService): ShapingsPort {
  return {
    open: (input) => shapings.open(input, "application"),
    addSources: (id, sources) => shapings.addSources(id, sources, "application"),
    get: async (id) => {
      const found = await shapings.get(id);
      return found.ok ? found.value : undefined;
    },
    holdsMessage: async (projectId, id, messageId) => {
      const found = await shapings.get(id);
      return (
        found.ok &&
        found.value.projectId === projectId &&
        found.value.sources.some((s) => s.kind === "message" && s.messageId === messageId)
      );
    },
    listOpen: async (projectId) =>
      (await shapings.listShapings(projectId))
        .filter((row) => row.state.stage !== "approved" && row.state.stage !== "declined")
        .map((row) => {
          const unit = {
            id: row.id,
            title: row.title,
            status: row.status,
            openedAt: row.openedAt,
          };
          const numbers = row.sources.flatMap((s) => (s.kind === "issue" ? [s.number] : []));
          const issues = [...new Set(numbers)].toSorted((a, b) => a - b);
          return issues.length === 0 ? unit : { ...unit, issues };
        }),
  };
}

/** Requests the orchestrator opens and the waiting ones it lists, titled by their ask. */
export function requestsPortOf(requests: RequestsService): RequestsPort {
  return {
    open: async (raw) => {
      const opened = await requests.open(raw);
      return opened.ok ? ok({ id: opened.value.id }) : opened;
    },
    listWaiting: async (projectId) =>
      (await requests.listWaiting(projectId)).map((row) => ({
        id: row.id,
        kind: row.kind,
        title: row.ask,
        openedAt: row.openedAt,
      })),
  };
}

/** A project's repository and its orchestrator model; a missing project is `undefined`. */
export function projectsPortOf(projects: Pick<ProjectService, "get">): ProjectsPort {
  return {
    get: async (projectId) => {
      const found = await projects.get(projectId);
      if (!found.ok) return undefined;
      const { id, repo, settings } = found.value;
      return { id, repo, orchestratorModel: settings.value.orchestratorModel };
    },
  };
}

/** `get_status` of each kind of subject; a project's is the orchestrator's project status. */
export function statusReaderBySubject(
  project: Pick<OrchestratorService, "projectStatus">,
  others: Readonly<{ change: StatusReader; shaping: StatusReader }>,
): StatusReader {
  return {
    read: (binding) => {
      const { subject } = binding;
      return subject.kind === "project"
        ? project.projectStatus(subject.id)
        : others[subject.kind].read(binding);
    },
  };
}
