import { idOf, type ChangeId, type ProjectId } from "@livespec/contracts";
import { ManualTimers } from "@livespec/contracts/fakes";
import { createRoutingLog } from "@livespec/inputs";
import { inputsMigrations, type InputsDb } from "@livespec/inputs";
import { setupInputs } from "@livespec/inputs/testing";
import { createTestStore } from "@livespec/store/testing";
import { orchestratorMigrations } from "../../src/store/migrations.ts";
import { sqliteChatStore } from "../../src/store/chat-repository.ts";
import { sqliteIssueLabelStore } from "../../src/store/issue-labels.ts";
import type { OrchestratorDb } from "../../src/store/schema.ts";
import { createOrchestratorService } from "../../src/server/orchestrator-service.ts";
import type { OrchestratorDeps } from "../../src/server/deps.ts";
import { createMessageLock } from "../../src/server/message-lock.ts";
import {
  fakeChanges,
  fakeProjects,
  fakeRequests,
  fakeShapings,
  recordingConversation,
} from "./fake-ports.ts";
import { ScriptedForge } from "./scripted-forge.ts";

export const P1 = idOf("project", "p1");
export const P2 = idOf("project", "p2");

/** A migrated store with both modules, fakes for the ports and the service over them. */
export async function setupOrchestrator(projects: readonly ProjectId[] = [P1, P2]) {
  const store = await createTestStore<OrchestratorDb & InputsDb>({
    modules: [inputsMigrations, orchestratorMigrations],
  });
  let count = 0;
  const db = store.db.withPlugin({
    transformQuery: (a) => {
      count += 1;
      return a.node;
    },
    transformResult: async (a) => a.result,
  });
  const inputs = await setupInputs({ db });
  const routing = createRoutingLog(inputs.deps);
  const changes = fakeChanges(routing);
  const shapings = fakeShapings();
  const requests = fakeRequests();
  const projectsPort = fakeProjects();
  for (const p of projects) projectsPort.add(p);
  const chat = sqliteChatStore(db);
  const forge = new ScriptedForge(inputs.clock);
  const timers = new ManualTimers();
  const conversation = recordingConversation(chat);
  const labels = sqliteIssueLabelStore(db);
  /** Issues approved Shapings cover, merged with the routing links as the composition root does. */
  const covered = new Map<ChangeId, readonly number[]>();
  const changeIssues = async (p: ProjectId) => {
    const merged = new Map(await routing.changeIssues(p));
    for (const [id, issues] of covered) {
      const all = [...new Set([...(merged.get(id) ?? []), ...issues])];
      merged.set(
        id,
        all.toSorted((a, b) => a - b),
      );
    }
    return merged;
  };
  const deps: OrchestratorDeps = {
    chat,
    inputs: inputs.queue,
    routing,
    routingDeps: inputs.deps,
    changes,
    shapings,
    requests,
    projects: projectsPort,
    forge: forge.project,
    changeIssues,
    labels,
    timers,
    conversation,
    messageLock: createMessageLock(),
    clock: inputs.clock,
    ids: inputs.ids,
    bus: inputs.bus,
    logger: inputs.logger,
    tracer: inputs.tracer,
  };
  return {
    ...inputs,
    store,
    db,
    storeQueries: {
      get count() {
        return count;
      },
      reset: () => {
        count = 0;
      },
    },
    chat,
    routing,
    changes,
    shapings,
    requests,
    projects: projectsPort,
    conversation,
    forge,
    timers,
    labels,
    covered,
    deps,
    service: createOrchestratorService(deps),
    dispose: () => store.dispose(),
  };
}

export type OrchestratorTestbed = Awaited<ReturnType<typeof setupOrchestrator>>;
