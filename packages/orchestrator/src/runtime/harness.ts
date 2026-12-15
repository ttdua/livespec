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

/** pi-durable tables share the app store's file under this prefix. */
export const PI_TABLE_PREFIX = "pi_";

/**
 * Resolves in a later macrotask. pi-durable (`node:sqlite`) holds `BEGIN IMMEDIATE` across the
 * microtasks of a commit, and the app store (`bun:sqlite`) waits for the lock synchronously on the
 * same thread, so an app write made in the middle of a harness commit blocks until `SQLITE_BUSY`.
 * Await this between a harness call and an app write that follows it.
 */
export const afterHarnessCommits = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

/** Reports carry the kind and task name only, never payloads. */
const reportFields = (report: Report): Record<string, string> => {
  const task = "task" in report ? report.task : undefined;
  return task === undefined ? { kind: report.kind } : { kind: report.kind, task: task.kind };
};

/**
 * Opens pi-durable on the app store's SQLite file with tables prefixed `pi_`. The registry holds
 * only `extension`, the default selection is exactly it, and there is no execution environment,
 * so no file or shell tool could run.
 */
export async function openOrchestratorHarness(deps: {
  storePath: string;
  source: OrchestratorModelSource;
  extension: Extension;
  logger: Logger;
}): Promise<OrchestratorHarness> {
  const { storePath, source, extension, logger } = deps;
  const storage = await openNodeSqliteStorage(storePath, { prefix: PI_TABLE_PREFIX });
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
        onReport: (report) => logger.warn("orchestrator harness report", reportFields(report)),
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
