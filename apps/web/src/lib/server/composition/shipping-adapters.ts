import type {
  Change,
  ChangeRepository,
  ChangesService,
  ExitIssue,
  PhaseExitCheck,
} from "@livespec/changes";
import { domainError, err, ok, type DocId } from "@livespec/contracts";
import type {
  Conflict,
  DeltaOp,
  DocItem,
  DurableDocs,
  ValidationIssue,
} from "@livespec/durable-docs";
import type { ProjectForge } from "@livespec/mcp";
import type { ProjectRepository } from "@livespec/projects";
import type { RequestRepository } from "@livespec/requests";
import type { ShipChange, ShipChanges, ShipDocs, ShipForge, ShipGates } from "@livespec/shipping";
import type { ProjectCredentials } from "./ship-repo.ts";

function stageOf({ state }: Change): Pick<ShipChange, "stage" | "phase"> {
  if (state.stage === "closed") return { stage: state.outcome.kind };
  if (state.stage === "not-started") return { stage: state.stage };
  const { phaseId: id, kind, iteration } = state.phase;
  return { stage: state.stage, phase: { id, kind, iteration } };
}

const shipChangeOf = (change: Change): ShipChange => ({
  id: change.id,
  projectId: change.projectId,
  name: change.name,
  summary: change.context.summary,
  fromShaping: change.shapingId !== undefined,
  version: change.version,
  ...stageOf(change),
});

/**
 * Changes read from the repositories, never from the changes service, whose list asks shipping
 * for its status signals. `service` is resolved on first use.
 */
export function shipChangesOf(deps: {
  changes: Pick<ChangeRepository, "get" | "byProject" | "openByProject">;
  projects: Pick<ProjectRepository, "list">;
  service: () => Pick<ChangesService, "mergeIssues" | "recordMerge">;
}): ShipChanges {
  const { changes, projects, service } = deps;
  return {
    get: async (id) => {
      const change = await changes.get(id);
      return change === undefined ? undefined : shipChangeOf(change);
    },
    ofProject: async (id) => (await changes.byProject(id)).map(shipChangeOf),
    inShip: async () => {
      const inShip: ShipChange[] = [];
      for (const { id } of await projects.list()) {
        const open = (await changes.openByProject(id)).map(shipChangeOf);
        inShip.push(...open.filter((c) => c.phase?.kind === "ship"));
      }
      return inShip;
    },
    mergeIssues: (id) => service().mergeIssues(id),
    recordMerge: async (id, sha) => {
      const recorded = await service().recordMerge(id, sha);
      return recorded.ok ? ok(undefined) : recorded;
    },
  };
}

/** The approved Ship gate of a phase iteration that was opened last. */
export function shipGatesOf(requests: Pick<RequestRepository, "gates">): ShipGates {
  return {
    approved: async (changeId, phaseId, iteration) =>
      (await requests.gates(changeId, phaseId, iteration)).findLast(
        ({ kind, state }) =>
          kind === "ship-gate" && state.stage === "answered" && state.answer.optionId === "approve",
      )?.id,
  };
}

const VERBS = { add: "Added", change: "Changed", remove: "Removed" } as const;

/** The name of a spec item; `undefined` for a kind that has one item only. */
function nameOf(item: DeltaOp | DocItem): string | undefined {
  switch (item.kind) {
    case "capability":
    case "requirement":
      return item.content?.name;
    case "glossary-term":
      return item.content?.term;
    case "decision":
      return item.content?.title;
    case "product":
    case "constraints":
    default:
      return undefined;
  }
}

function deltaLine(op: DeltaOp, living: ReadonlyMap<DocId, DocItem>): string {
  const item = op.op === "remove" ? living.get(op.itemId) : op;
  const name = item && nameOf(item);
  const what = `- ${VERBS[op.op]} ${op.kind.replace("-", " ")}`;
  return name === undefined ? what : `${what}: ${name}`;
}

/** One line per operation of a change's delta, in the order they were first written. */
export function shipDocsOf(docs: Pick<DurableDocs, "delta" | "living">): ShipDocs {
  return {
    deltaLines: async (projectId, changeId) => {
      const ops = await docs.delta(changeId);
      const living = new Map((await docs.living(projectId)).map((item) => [item.id, item]));
      return ops.map((op) => deltaLine(op, living));
    },
  };
}

/**
 * The project's forge and integration branch. `not-found` means only that the project was removed:
 * the credentials are read first, because a forge client whose login is gone answers `not-found`
 * to every call.
 */
export function shipForgeOf(deps: {
  forge: ProjectForge;
  projects: Pick<ProjectRepository, "findById">;
  credentials: ProjectCredentials;
}): ShipForge {
  return {
    forProject: async (id) => {
      const project = await deps.projects.findById(id);
      if (project === undefined) return err(domainError("not-found", "the project was removed"));
      const auth = await deps.credentials(project);
      if (!auth.ok) return auth;
      const target = await deps.forge.forProject(id);
      return target.ok ? ok({ ...target.value, base: project.integrationBranch }) : target;
    },
  };
}

const SOURCE = "durable-docs";

/** The exit issue of one conflict of a change's delta. */
export const conflictIssue = (
  c: Readonly<{ itemId: string }> & Pick<Conflict, "baseVersion" | "currentVersion">,
): ExitIssue => ({
  source: SOURCE,
  code: "spec-conflict",
  message: `the delta is based on version ${c.baseVersion} of ${c.itemId}, now at version ${c.currentVersion}`,
  subject: c.itemId,
});

/** The exit issue of one validation error of the docs with a change's delta applied. */
export const invalidDocsIssue = ({
  itemId,
  message,
}: Readonly<{ itemId: string }> & Pick<ValidationIssue, "message">): ExitIssue => ({
  source: SOURCE,
  code: "invalid-docs",
  message,
  subject: itemId,
});

/** Checks the delta of a change in every phase of kind `ship`, whatever checks its pack names. */
export function shipDocsCheckOf(docs: Pick<DurableDocs, "conflicts" | "validate">): PhaseExitCheck {
  return {
    issues: async ({ change: { id, projectId }, phase }) => {
      if (phase.kind !== "ship") return [];
      const conflicts = await docs.conflicts(projectId, id);
      const invalid = await docs.validate(projectId, id);
      return [...conflicts.map(conflictIssue), ...invalid.map(invalidDocsIssue)];
    },
  };
}
