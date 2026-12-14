import type { Async, ProjectId, SessionId } from "@livespec/contracts";
import type {
  DeliveryRecord,
  FetchErrorCode,
  PrepareRequest,
  PreparedSession,
  ProjectSkillSetting,
  SettingInput,
  SkillRecord,
  SkillVersion,
  SourceRecord,
  SourceSpec,
  UpdateResult,
} from "../domain/values.ts";
import type { SkillLibraryDeps } from "./deps.ts";
import { importSource } from "./import-source.ts";
import { createPrepareSession } from "./prepare-session.ts";
import { projectSkills, setProjectSkill } from "./project-settings.ts";
import { deliveryFor, listAllVersions, listSkills, listSources, listVersions } from "./queries.ts";
import { createSerial } from "./serial.ts";
import { traced } from "./traced.ts";
import { updateSource } from "./update-source.ts";

export type ImportErrorCode =
  | FetchErrorCode
  | "no-skills"
  | "invalid-skill"
  | "name-taken"
  | "source-exists";

export type SkillLibraryErrorCode =
  | ImportErrorCode
  | "source-not-found"
  | "invalid-setting"
  | "skill-not-found"
  | "pack-not-found"
  | "invalid-request"
  | "exclude-failed"
  | "not-found";

export type SkillLibrary = {
  importSource(
    spec: SourceSpec,
  ): Async<{ source: SourceRecord; skills: readonly string[] }, ImportErrorCode>;
  updateSource(id: number): Async<UpdateResult, ImportErrorCode | "source-not-found">;
  listSources(): Promise<readonly SourceRecord[]>;
  listSkills(): Promise<readonly SkillRecord[]>;
  listVersions(name: string): Async<readonly SkillVersion[], "skill-not-found">;
  listAllVersions(): Promise<ReadonlyMap<string, readonly SkillVersion[]>>;
  projectSkills(projectId: ProjectId): Promise<readonly ProjectSkillSetting[]>;
  setProjectSkill(
    projectId: ProjectId,
    name: string,
    input: SettingInput,
  ): Async<ProjectSkillSetting, "invalid-setting">;
  prepareSession(
    req: PrepareRequest,
  ): Async<
    PreparedSession,
    "pack-not-found" | "invalid-skill" | "invalid-request" | "exclude-failed"
  >;
  deliveryFor(sessionId: SessionId): Async<DeliveryRecord, "not-found">;
};

/** Wires the commands to the deps; each command lives in its own module. */
export function createSkillLibrary(deps: SkillLibraryDeps): SkillLibrary {
  const sourceOps = createSerial();
  const prepareSession = createPrepareSession(deps);
  const library: SkillLibrary = {
    importSource: (spec) => sourceOps(() => importSource(deps, spec)),
    updateSource: (id) => sourceOps(() => updateSource(deps, id)),
    listSources: () => listSources(deps),
    listSkills: () => listSkills(deps),
    listVersions: (name) => listVersions(deps, name),
    listAllVersions: () => listAllVersions(deps),
    projectSkills: (projectId) => projectSkills(deps, projectId),
    setProjectSkill: (projectId, name, setting) =>
      setProjectSkill(deps, { projectId, name, setting }),
    prepareSession,
    deliveryFor: (sessionId) => deliveryFor(deps, sessionId),
  };
  return traced(deps.tracer, library);
}
