import { form, getRequestEvent, query } from "$app/server";
import { knownRuntimes } from "@livespec/session-pool";
import { appScope } from "#lib/server/composition/app-scope.ts";
import {
  EventBusToken,
  LoggerToken,
  ModelPoolsToken,
  PoolsStampsToken,
} from "#lib/server/composition/tokens.ts";
import {
  agentIdFormSchema,
  modelFormSchema,
  runtimeAddSchema,
  runtimeEditSchema,
  runtimeSwitchSchema,
} from "../schemas/worker-pool.schema.ts";
import { poolsVersions } from "../server/pools-stamps.ts";
import {
  addRuntime as addRuntimeTo,
  checkRuntime as checkRuntimeOf,
  editRuntime as editRuntimeOf,
  saveModel,
  switchRuntime as switchRuntimeOf,
  workerPoolView,
  type WorkerPoolDeps,
} from "../server/worker-pool.service.ts";
import { refuseUnlessGone } from "./invalid-issues.ts";

function deps(): WorkerPoolDeps {
  const { scope } = getRequestEvent().locals;
  return {
    pools: scope.resolve(ModelPoolsToken),
    stamps: scope.resolve(PoolsStampsToken),
    known: knownRuntimes(),
    logger: scope.resolve(LoggerToken),
  };
}

export const getWorkerPool = query(async () => workerPoolView(deps()));

/** The pool stamps of both sides; the page reads a side again when its view is behind. */
export const getPoolsVersions = query.live(async () => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const scope = await appScope();
  return poolsVersions(scope.resolve(PoolsStampsToken), scope.resolve(EventBusToken), abort);
});

/**
 * Runs a worker pool command and re-sets the page query, after a refusal too. A runtime or model
 * that no longer exists is answered as the form's `gone` result.
 */
async function run(
  command: (d: WorkerPoolDeps) => ReturnType<typeof saveModel>,
): Promise<{ readonly gone: string } | undefined> {
  const d = deps();
  const done = await command(d);
  getWorkerPool().set(await workerPoolView(d));
  return done.ok ? undefined : refuseUnlessGone(done.error);
}

export const addRuntime = form(runtimeAddSchema, (data) => run((d) => addRuntimeTo(d, data)));

export const editRuntime = form(runtimeEditSchema, (data) => run((d) => editRuntimeOf(d, data)));

export const switchRuntime = form(runtimeSwitchSchema, (data) =>
  run((d) => switchRuntimeOf(d, data)),
);

export const checkRuntime = form(agentIdFormSchema, (data) => run((d) => checkRuntimeOf(d, data)));

export const saveWorkerModel = form(modelFormSchema, (data) => run((d) => saveModel(d, data)));
