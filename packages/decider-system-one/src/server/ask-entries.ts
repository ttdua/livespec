import {
  domainError,
  err,
  type Async,
  type DeciderErrorCode,
  type DeciderPort,
  type Logger,
} from "@livespec/contracts";
import type { DeciderEntry } from "../domain/entry.ts";
import type { DecisionKind } from "../domain/records.ts";
import { walk, type WalkResult } from "./walk.ts";

type Deps = {
  reserveStart: () => Promise<DeciderEntry[]>;
  ports: (entry: DeciderEntry) => DeciderPort;
  logger: Logger;
};

export type AskEntries = <T>(
  kind: DecisionKind,
  ask: (port: DeciderPort) => Async<T, DeciderErrorCode>,
) => Promise<WalkResult<T>>;

/** Reserves the start, then asks each entry once; logs entry ids and outcomes only. */
export function createAskEntries(deps: Deps): AskEntries {
  const { reserveStart, ports, logger } = deps;
  return async (kind, ask) => {
    const order = await reserveStart();
    return walk(order, async (entry) => {
      const result = await safely(() => ask(ports(entry)));
      logger.info("decider entry asked", {
        kind,
        entry: entry.id,
        outcome: result.ok ? "ok" : result.error.code,
      });
      return result;
    });
  };
}

async function safely<T>(run: () => Async<T, DeciderErrorCode>) {
  try {
    return await run();
  } catch {
    return err(domainError("unavailable", "decider adapter failed"));
  }
}
