import type { Async, DomainError, ProjectId } from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type { PacksServiceDeps } from "./deps.ts";
import { installPack, type InstallResult } from "./install-pack.ts";
import { listPacks, type PackList } from "./list-packs.ts";
import type { PackSource, PinnedFlow } from "./ports.ts";
import { resolvePin, type PackPin } from "./resolve-pin.ts";
import { createSerial } from "./serial.ts";
import { updatePack, type UpdateError } from "./update-pack.ts";

export type PacksService = {
  install(src: PackSource): Async<InstallResult, "invalid-manifest" | "source-mismatch">;
  update(packId: string): Async<InstallResult, UpdateError>;
  resolvePin(projectId: ProjectId): Async<PackPin, "project-not-found" | "pack-not-installed">;
  list(projectId?: ProjectId): Promise<PackList>;
  /** Flows of the given versions in one read; unknown ids are absent, duplicates collapse. */
  flows(versionIds: readonly string[]): Promise<readonly PinnedFlow[]>;
};

/** Failures carry code and message only: never source URLs or file contents. */
function logFailure(
  deps: PacksServiceDeps,
  msg: string,
  fields: Record<string, string>,
  error: DomainError<string>,
): void {
  deps.logger.warn(msg, { ...fields, code: error.code, message: error.message });
}

export function createPacksService(deps: PacksServiceDeps): PacksService {
  // Install and update read then write across awaits; one chain per service keeps them atomic.
  const serial = createSerial();
  return {
    install: (src) =>
      traced(deps.tracer, "packs.install", {}, async (span) => {
        const result = await serial(() => installPack(deps, src));
        if (result.ok) span.setAttribute("pack.id", result.value.pack.id);
        else logFailure(deps, "pack install failed", {}, result.error);
        return result;
      }),
    update: (packId) =>
      traced(deps.tracer, "packs.update", { "pack.id": packId }, async () => {
        const result = await serial(() => updatePack(deps, packId));
        if (!result.ok) logFailure(deps, "pack update failed", { packId }, result.error);
        return result;
      }),
    resolvePin: (projectId) =>
      traced(deps.tracer, "packs.resolve", {}, async (span) => {
        const result = await resolvePin(deps, projectId);
        if (result.ok) span.setAttribute("pack.id", result.value.packId);
        else logFailure(deps, "pack resolve failed", { projectId }, result.error);
        return result;
      }),
    list: (projectId) => deps.tracer.span("packs.list", () => listPacks(deps, projectId)),
    flows: (versionIds) => {
      const unique = [...new Set(versionIds)];
      return deps.tracer.span("packs.flows", () => deps.repo.flows(unique), {
        "pack.versions": unique.length,
      });
    },
  };
}
