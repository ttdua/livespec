import {
  err,
  ok,
  type Async,
  type ModelRef,
  type ProjectId,
  type Result,
  type Span,
  domainError,
} from "@livespec/contracts";
import { transact } from "@livespec/store";
import { createProject, projectHeld, projectRemoved } from "../domain/project.ts";
import { changeProjectSettings } from "../domain/project-settings.ts";
import { validateNewProject } from "../domain/validate-project.ts";
import { validateProjectSettingsPatch } from "../domain/validate-settings.ts";
import {
  type HistoryEntry,
  type Project,
  type ProjectErrorCode,
  type ProjectSettings,
} from "../domain/values.ts";
import { reposFor, type ProjectServiceDeps, type SettingsUnit } from "./deps.ts";
import { publishAfterCommit, traced } from "@livespec/contracts/app";

export type ProjectService = {
  add(input: unknown): Async<Project, ProjectErrorCode>;
  get(id: ProjectId): Async<Project, "project-not-found">;
  /** Removes the project, refusing while it has holders. */
  remove(id: ProjectId): Async<Project, "project-held" | "project-not-found">;
  /** Removes the project without reading its holders: failed setup and fixture reset only. */
  discard(id: ProjectId): Async<Project, "project-not-found">;
  list(): Promise<readonly Project[]>;
  changeSettings(
    id: ProjectId,
    expectedVersion: number,
    patch: unknown,
  ): Async<Project, ProjectErrorCode>;
  history(id: ProjectId): Async<readonly HistoryEntry<ProjectSettings>[], "project-not-found">;
};

const notFound = (id: ProjectId) =>
  err(domainError("project-not-found", `project ${id} not found`, { projectId: id }));

async function addProject(
  deps: ProjectServiceDeps,
  span: Span,
  input: unknown,
): Async<Project, ProjectErrorCode> {
  const valid = validateNewProject(input);
  if (!valid.ok) return err(valid.error);
  const refused = await checkModel(deps, valid.value.orchestratorModel);
  if (refused !== undefined) return err(refused);
  const { value, events } = await transact(deps.db, deps.clock, async (uow: SettingsUnit) => {
    const repos = reposFor(deps.repos, uow);
    const app = await repos.appSettings.get();
    if (app === undefined) throw new Error("app settings missing");
    const created = createProject(valid.value, app.value.projectsRoot, deps.ids.next("project"), {
      now: deps.clock.now(),
      eventId: deps.ids.next("event"),
    });
    const inserted = await repos.projects.insert(created.project, created.history);
    if (!inserted.ok) return err(inserted.error);
    uow.recordEvent(created.event);
    return ok(created.project);
  });
  if (value.ok) span.setAttribute("project.id", value.value.id);
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

async function removeFound(
  deps: ProjectServiceDeps,
  uow: SettingsUnit,
  project: Project,
): Promise<Result<Project, never>> {
  await reposFor(deps.repos, uow).projects.remove(project.id);
  uow.recordEvent(
    projectRemoved(project, { now: deps.clock.now(), eventId: deps.ids.next("event") }),
  );
  return ok(project);
}

async function removeProject(
  deps: ProjectServiceDeps,
  id: ProjectId,
): Async<Project, "project-held" | "project-not-found"> {
  const { value, events } = await deps.guarded.transact(async (uow, guards) => {
    const project = await reposFor(deps.repos, uow).projects.findById(id);
    if (project === undefined) return notFound(id);
    const holders = await guards.holders(id);
    if (holders.length > 0) return err(projectHeld(holders));
    return removeFound(deps, uow, project);
  });
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

async function discardProject(
  deps: ProjectServiceDeps,
  id: ProjectId,
): Async<Project, "project-not-found"> {
  const { value, events } = await transact(deps.db, deps.clock, async (uow: SettingsUnit) => {
    const project = await reposFor(deps.repos, uow).projects.findById(id);
    if (project === undefined) return notFound(id);
    return removeFound(deps, uow, project);
  });
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

async function checkModel(deps: ProjectServiceDeps, ref: ModelRef) {
  if (deps.modelGuard === undefined) return undefined;
  const guarded = await deps.modelGuard.check(ref);
  return guarded.ok ? undefined : guarded.error;
}

/** The model refusal, if any; skipped for a missing project, a stale version or an unchanged model. */
async function guardModelSwitch(
  deps: ProjectServiceDeps,
  id: ProjectId,
  expectedVersion: number,
  target: ModelRef | undefined,
) {
  if (deps.modelGuard === undefined || target === undefined) return undefined;
  const project = await deps.repos(deps.db).projects.findById(id);
  if (project === undefined || project.settings.version !== expectedVersion) return undefined;
  const current = project.settings.value.orchestratorModel;
  if (target.agentId === current.agentId && target.modelId === current.modelId) return undefined;
  return checkModel(deps, target);
}

async function changeSettings(
  deps: ProjectServiceDeps,
  id: ProjectId,
  expectedVersion: number,
  patchInput: unknown,
): Async<Project, ProjectErrorCode> {
  const patch = validateProjectSettingsPatch(patchInput);
  if (!patch.ok) return err(patch.error);
  const modelRefused = await guardModelSwitch(
    deps,
    id,
    expectedVersion,
    patch.value.orchestratorModel,
  );
  const { value, events } = await deps.guarded.transact(async (uow, guards) => {
    const { projects } = reposFor(deps.repos, uow);
    const project = await projects.findById(id);
    if (project === undefined) return notFound(id);
    const decided = changeProjectSettings(project, expectedVersion, patch.value, {
      now: deps.clock.now(),
      eventId: deps.ids.next("event"),
    });
    if (!decided.ok) return err(decided.error);
    const { change, event } = decided.value;
    if (change.kind === "unchanged") return ok(project);
    const target = patch.value.workflowPack;
    if (target !== undefined && target !== project.settings.value.workflowPack) {
      const allowed = await guards.pack.check(id, target);
      if (!allowed.ok) return err(allowed.error);
    }
    if (modelRefused !== undefined) return err(modelRefused);
    const saved = await projects.saveSettings(id, expectedVersion, change.next, change.history);
    if (!saved.ok) return err(saved.error);
    if (event !== undefined) uow.recordEvent(event);
    return ok({ ...project, settings: change.next });
  });
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

async function getProject(
  deps: ProjectServiceDeps,
  id: ProjectId,
): Async<Project, "project-not-found"> {
  const project = await deps.repos(deps.db).projects.findById(id);
  return project === undefined ? notFound(id) : ok(project);
}

async function projectHistory(
  deps: ProjectServiceDeps,
  id: ProjectId,
): Async<readonly HistoryEntry<ProjectSettings>[], "project-not-found"> {
  const { projects } = deps.repos(deps.db);
  if ((await projects.findById(id)) === undefined) return notFound(id);
  return ok(await projects.history(id));
}

export function createProjectService(deps: ProjectServiceDeps): ProjectService {
  return {
    add: (input) =>
      traced(deps.tracer, "projects.add-project", {}, (span) => addProject(deps, span, input)),
    get: (id) => getProject(deps, id),
    remove: (id) =>
      traced(deps.tracer, "projects.remove", { "project.id": id }, () => removeProject(deps, id)),
    discard: (id) =>
      traced(deps.tracer, "projects.discard", { "project.id": id }, () => discardProject(deps, id)),
    list: () => deps.repos(deps.db).projects.list(),
    changeSettings: (id, expectedVersion, patch) =>
      traced(deps.tracer, "projects.change-settings", { "project.id": id }, () =>
        changeSettings(deps, id, expectedVersion, patch),
      ),
    history: (id) => projectHistory(deps, id),
  };
}
