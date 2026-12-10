import type { Async, ProjectId } from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type { PacksServiceDeps } from "./deps.ts";
import { installPack, type InstallResult } from "./install-pack.ts";
import { listPacks, type PackList } from "./list-packs.ts";
import type { PackSource } from "./ports.ts";
import { resolvePin, type PackPin } from "./resolve-pin.ts";
import { updatePack, type UpdateError } from "./update-pack.ts";

export type PacksService = {
  install(src: PackSource): Async<InstallResult, "invalid-manifest">;
  update(packId: string): Async<InstallResult, UpdateError>;
  resolvePin(projectId: ProjectId): Async<PackPin, "project-not-found" | "pack-not-installed">;
  list(projectId?: ProjectId): Promise<PackList>;
};

export function createPacksService(deps: PacksServiceDeps): PacksService {
  return {
    install: (src) =>
      traced(deps.tracer, "packs.install", {}, async (span) => {
        const result = await installPack(deps, src);
        if (result.ok) span.setAttribute("pack.id", result.value.pack.id);
        return result;
      }),
    update: (packId) =>
      traced(deps.tracer, "packs.update", { "pack.id": packId }, async () => {
        const result = await updatePack(deps, packId);
        if (!result.ok) {
          deps.logger.warn("pack update failed", {
            packId,
            code: result.error.code,
            message: result.error.message,
          });
        }
        return result;
      }),
    resolvePin: (projectId) =>
      traced(deps.tracer, "packs.resolve", {}, async (span) => {
        const result = await resolvePin(deps, projectId);
        if (result.ok) span.setAttribute("pack.id", result.value.packId);
        return result;
      }),
    list: (projectId) => deps.tracer.span("packs.list", () => listPacks(deps, projectId)),
  };
}
