import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  createRegistry,
  Harness,
  type Extension,
  type RegistryReader,
  type Report,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import type { Logger } from "@livespec/contracts";
import type { OrchestratorModelSource } from "./model-source.ts";

export type OrchestratorHarness = Readonly<{
  harness: Harness;
  registry: RegistryReader;
  /** Closes the harness, then its storage. */
  close(): Promise<void>;
}>;

/** pi-durable tables carry this prefix in their own file. */
export const PI_TABLE_PREFIX = "pi_";

/** Reports carry the kind and task name only, never payloads. */
const reportFields = (report: Report): Record<string, string> => {
  const task = "task" in report ? report.task : undefined;
  return task === undefined ? { kind: report.kind } : { kind: report.kind, task: task.kind };
};

/** Reports of these kinds mean work failed or was lost; the others (interrupted, outdated) are warnings. */
const ERROR_REPORTS: ReadonlySet<string> = new Set([
  "storage_failed",
  "task_faulted",
  "migration_failed",
  "extension_error",
  "host_error",
  "listener_error",
  "task_error",
]);

function logReport(logger: Logger, report: Report): void {
  const level = ERROR_REPORTS.has(report.kind) ? "error" : "warn";
  logger[level]("orchestrator harness report", reportFields(report));
}

/**
 * Opens pi-durable on its own SQLite file (`<dataDir>/orchestrator.db`), tables prefixed `pi_`.
 * Never the app store's file: both drivers on one thread would block each other's write lock.
 * The registry holds only `extension`, the default selection is exactly it, and there is no
 * execution environment, so no file or shell tool could run.
 */
export async function openOrchestratorHarness(deps: {
  piDbPath: string;
  source: OrchestratorModelSource;
  extension: Extension;
  logger: Logger;
}): Promise<OrchestratorHarness> {
  const { piDbPath, source, extension, logger } = deps;
  const storage = await openNodeSqliteStorage(piDbPath, { prefix: PI_TABLE_PREFIX });
  const registry = createRegistry();
  registry.install(extension);
  let harness: Harness;
  try {
    harness = await Harness.open(
      storage,
      {
        models: () => source.models(),
        registry,
        settings: { extensions: [extension], afterFailedRun: "continue" },
        onReport: (report) => logReport(logger, report),
      },
      BACKGROUND_CONTEXT,
    );
  } catch (error) {
    await storage.close(BACKGROUND_CONTEXT);
    throw error;
  }
  return {
    harness,
    registry,
    async close() {
      await harness.close(BACKGROUND_CONTEXT);
      await storage.close(BACKGROUND_CONTEXT);
    },
  };
}
