import type { Context } from "@earendil-works/chord/context";
import {
  defineTask,
  GenerationTask,
  hook,
  hookTask,
  LiveDoc,
  type AnyTask,
  type HookApi,
  type HookRegistration,
  type HookTask,
  type YieldDecision,
} from "@earendil-works/pi-durable";
import { idOf, type Logger, type ProjectId } from "@livespec/contracts";
import type { RoutingLog } from "@livespec/inputs";
import { NOT_ROUTED_REASON, routeNudgeText } from "../domain/texts.ts";
import type { ChatStore } from "../ports.ts";
import type { OrchestratorService } from "../server/orchestrator-service.ts";
import { ProjectDoc } from "./project-doc.ts";
import { readRunMessages, RouteNudgeEntry, unroutedOf } from "./run-entries.ts";

export type RoutingHooksDeps = Readonly<{
  chat: ChatStore;
  routing: RoutingLog;
  service: Pick<OrchestratorService, "routeFallback">;
  logger: Logger;
}>;

export type RoutingHooks = Readonly<{
  hooks: readonly HookRegistration[];
  tasks: readonly AnyTask[];
}>;

type Unrouted = Readonly<{ projectId: string; messageIds: string[] }>;

async function projectOf(api: HookApi, context: Context): Promise<ProjectId | undefined> {
  const doc = await api.snapshot(ProjectDoc, api.conversationId, context);
  return doc === undefined || doc.projectId === "" ? undefined : idOf("project", doc.projectId);
}

/**
 * Writes the nudge entry and asks pi-durable to continue the run with the nudge text. The entry
 * is the marker a later yield of the run reads, so a run is nudged once per message. The marker
 * is written even when pi-durable drops the continuation because a user message was queued.
 */
function routeNudgeTask() {
  return defineTask<Unrouted, { phase: "nudge" }, YieldDecision>({
    name: "livespec.route-nudge",
    version: 1,
    initial: () => ({ phase: "nudge" }),
    phases: {
      nudge: (task, runtime, context) =>
        runtime.commit(async (tx) => {
          const { messageIds } = task.input;
          await tx.appendEntry(RouteNudgeEntry, runtime.conversationId, { data: { messageIds } });
          const result = { continue: routeNudgeText(messageIds) };
          return { status: "terminal", outcome: { status: "completed", result } };
        }, context),
    },
    abort: (_task, runtime, context) =>
      runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
  });
}

/** Routes the run's leftover messages `reply` through the chat service; idempotent on rerun. */
function routeFallbackTask(deps: RoutingHooksDeps) {
  return defineTask<Unrouted, { phase: "route" }, null>({
    name: "livespec.route-fallback",
    version: 1,
    initial: () => ({ phase: "route" }),
    phases: {
      route: async (task, runtime, context) => {
        const projectId = idOf("project", task.input.projectId);
        for (const messageId of task.input.messageIds) {
          const routed = await deps.service.routeFallback(projectId, messageId, NOT_ROUTED_REASON);
          if (!routed.ok) {
            deps.logger.warn("orchestrator fallback refused", {
              projectId,
              messageId,
              code: routed.error.code,
            });
          }
        }
        await runtime.commit(
          () => ({ status: "terminal", outcome: { status: "completed", result: null } }),
          context,
        );
      },
    },
    abort: (_task, runtime, context) =>
      runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
  });
}

/**
 * The `onYield` nudge and the `afterRun` fallback that keep every user message handed to a run
 * routed once the run answers. A failed run is the run watcher's job (`run-watch.ts`).
 */
export function routingHooks(deps: RoutingHooksDeps): RoutingHooks {
  const RouteNudge = routeNudgeTask();
  const RouteFallback = routeFallbackTask(deps);

  async function onYield(api: HookApi, context: Context) {
    const projectId = await projectOf(api, context);
    const first = (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
    if (projectId === undefined || first === undefined) return undefined;
    const run = await readRunMessages(api, { first }, context);
    const unrouted = await unroutedOf(deps, projectId, run.messageIds);
    const fresh = unrouted.filter((id) => !run.nudged.has(id));
    if (fresh.length === 0) return undefined;
    const tasks: HookTask[] = [hookTask(RouteNudge, { projectId, messageIds: fresh })];
    return { kind: "tasks", tasks } as const;
  }

  const hooks = [
    hook(GenerationTask, {
      onYield: (_answer, api, context) => onYield(api, context),
      afterRun: async (run, api, context) => {
        const projectId = await projectOf(api, context);
        if (projectId === undefined) return undefined;
        const { messageIds } = await readRunMessages(api, run, context);
        const unrouted = await unroutedOf(deps, projectId, messageIds);
        if (unrouted.length === 0) return undefined;
        return { tasks: [hookTask(RouteFallback, { projectId, messageIds: [...unrouted] })] };
      },
    }),
  ];
  return { hooks, tasks: [RouteNudge, RouteFallback] };
}
