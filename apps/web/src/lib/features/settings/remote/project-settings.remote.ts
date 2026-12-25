import { error, redirect } from "@sveltejs/kit";
import { form, getRequestEvent, query } from "$app/server";
import { ok, parseId, type Async, type DomainError, type ProjectId } from "@livespec/contracts";
import { getProjects } from "#lib/features/projects/index.ts";
import {
  McpLibraryToken,
  ProjectsToken,
  SkillLibraryToken,
  SpecInitToken,
} from "#lib/server/composition/tokens.ts";
import { invalidFromDomain } from "#lib/server/remote/domain-error.ts";
import { folderIssues, toFolders } from "../domain/folder-lines.ts";
import { detailIssues } from "../domain/messages.ts";
import { projectIdSchema } from "../schemas/project-id.schema.ts";
import { projectModelsSchema } from "../schemas/project-models.schema.ts";
import {
  deleteProjectFormSchema,
  denialFormSchema,
  initSpecsFormSchema,
  optInFormSchema,
  packSwitchFormSchema,
  skillSettingFormSchema,
  writableFoldersFormSchema,
} from "../schemas/project-settings.schema.ts";
import { deleteProjectOutcome } from "../server/delete-project.ts";
import { projectSettingsView } from "../server/project-settings.service.ts";
import { projectSettingsSources } from "../server/scope-sources.ts";
import { invalidIssues } from "./invalid-issues.ts";

const scope = () => getRequestEvent().locals.scope;
const NOT_FOUND = "Project not found";

function projectOf(raw: string): ProjectId {
  const id = parseId("project", raw);
  if (!id.ok) error(404, NOT_FOUND);
  return id.value;
}

async function viewOf(raw: string) {
  const view = await projectSettingsView(projectSettingsSources(scope()), raw);
  if (!view.ok) error(404, NOT_FOUND);
  return view.value;
}

export const getProjectSettings = query(projectIdSchema, async (raw) => viewOf(raw));

/**
 * Runs an edit, then re-sets the page query with a fresh view: after a refusal too, because the row
 * may be gone (`server-not-found`, `skill-not-found`) or a holder may have appeared. A refusal is
 * then shown on the form by `refuse`.
 */
async function edit<T>(
  projectId: string,
  run: Async<T, string>,
  refuse: (error: DomainError<string>) => never = invalidFromDomain,
): Promise<T> {
  const result = await run;
  getProjectSettings(projectId).set(await viewOf(projectId));
  if (!result.ok) refuse(result.error);
  return result.value;
}

export const switchPack = form(
  packSwitchFormSchema,
  async ({ projectId, expectedVersion, packId }) => {
    const id = projectOf(projectId);
    const projects = scope().resolve(ProjectsToken);
    await edit(projectId, projects.changeSettings(id, expectedVersion, { workflowPack: packId }));
  },
);

export const saveProjectModels = form(
  projectModelsSchema,
  async ({ projectId, expectedVersion, mode, frontier }) => {
    const id = projectOf(projectId);
    const projects = scope().resolve(ProjectsToken);
    await edit(projectId, projects.changeSettings(id, expectedVersion, { mode, frontier }));
  },
);

/** `setWritableFolders.for(projectId)`: replaces the list with the lines of `folders`. */
export const setWritableFolders = form(
  writableFoldersFormSchema,
  async ({ projectId, expectedVersion, folders }) => {
    const id = projectOf(projectId);
    const projects = scope().resolve(ProjectsToken);
    const writableFolders = toFolders(folders);
    await edit(
      projectId,
      projects.changeSettings(id, expectedVersion, { writableFolders }),
      (refusal) => {
        const issues = folderIssues(writableFolders, detailIssues(refusal));
        if (issues.length > 0) invalidIssues(issues);
        invalidFromDomain(refusal);
      },
    );
  },
);

export const setProjectSkill = form(
  skillSettingFormSchema,
  async ({ projectId, name, enabled, roles, phaseKinds }) => {
    const id = projectOf(projectId);
    const skills = scope().resolve(SkillLibraryToken);
    await edit(projectId, skills.setProjectSkill(id, name, { enabled, roles, phaseKinds }));
  },
);

export const setMcpOptIn = form(
  optInFormSchema,
  async ({ projectId, name, on, roles, phaseKinds }) => {
    const id = projectOf(projectId);
    const mcp = scope().resolve(McpLibraryToken);
    await edit(
      projectId,
      on
        ? mcp.optIn(id, name, { roles, phaseKinds })
        : mcp.optOut(id, name).then((r) => (r.ok ? ok(null) : r)),
    );
  },
);

/** `setRuntimeDenial.for("<agentId>:<kind>:<name>")`: denies or allows a server or tool for a role. */
export const setRuntimeDenial = form(
  denialFormSchema,
  async ({ projectId, kind, name, role, action }) => {
    const id = projectOf(projectId);
    const mcp = scope().resolve(McpLibraryToken);
    const denial = { role, kind, name };
    await edit(projectId, action === "deny" ? mcp.deny(id, denial) : mcp.allow(id, denial));
  },
);

export const initSpecs = form(initSpecsFormSchema, async ({ projectId }) => {
  const id = projectOf(projectId);
  const started = await edit(projectId, scope().resolve(SpecInitToken).start(id));
  return { started };
});

export const deleteProject = form(deleteProjectFormSchema, async ({ projectId }) => {
  const id = projectOf(projectId);
  const outcome = await deleteProjectOutcome(
    {
      projects: scope().resolve(ProjectsToken),
      view: () => projectSettingsView(projectSettingsSources(scope()), projectId),
    },
    id,
  );
  if (outcome.kind === "gone") {
    void getProjects().refresh();
    redirect(303, "/");
  }
  getProjectSettings(projectId).set(outcome.view);
  invalidFromDomain(outcome.error);
});
