import type { ChangesService } from "@livespec/changes";
import { idOf } from "@livespec/contracts";
import type {
  ChangeId,
  Clock,
  DomainEvent,
  IdGenerator,
  ProjectId,
  SessionId,
} from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { DurableDocs } from "@livespec/durable-docs";
import type { RequestsService } from "@livespec/requests";
import type { UserAnswers } from "@livespec/requests/user";
import { createRunRepository, type RunRepository } from "@livespec/repo-git";
import type { ScoutsService } from "@livespec/scouts";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import type { ShapingsService } from "@livespec/shapings";
import { sqliteUnitRepositories, type UnitRepository } from "@livespec/units";
import {
  ChangesToken,
  DurableDocsToken,
  EffectDispatcherToken,
  IdGeneratorToken,
  ScoutsToken,
  RequestsToken,
  ShapingsToken,
  StoreToken,
  UserAnswersToken,
} from "#lib/server/composition/tokens.ts";
import type { ChatSeedPorts } from "./chat-seed.ts";
import { chatSeedPorts } from "./chat-seed-ports.ts";
import { unwrap } from "./board-seed-steps.ts";
import type { Handles } from "./handles.ts";
import type { SpecsSeedDeps } from "./specs-seed.ts";
import { addSubagent, storeEnded } from "./timeline-seed-sessions.ts";
import { publish } from "./timeline-seed-ports.ts";

/** Apart by at least this, so two stored rows never share a time. */
const TICK_MS = 2;

/** What the request seeds and drives run over. */
export type RequestSeedPorts = Pick<
  ChatSeedPorts,
  "projects" | "forge" | "items" | "steps" | "docs" | "orchestrator"
> & {
  requests: Pick<RequestsService, "open" | "get" | "reply" | "revise" | "withdraw">;
  answers: UserAnswers;
  specs: SpecsSeedDeps;
  changes: Pick<ChangesService, "listChanges" | "writeDocument" | "document">;
  drafts: Pick<DurableDocs, "draft" | "discard">;
  shapings: Pick<ShapingsService, "get">;
  ids: IdGenerator;
  /** The fixture clock; `tick` moves it, so what is stored next is later. */
  clock: Pick<Clock, "now"> & { tick(): void };
  units: UnitRepository;
  /** The base runs of the plans. */
  runs: RunRepository;
  /** Has the plan approvals of the change checked and edited for real. */
  checkPlan(changeId: ChangeId): void;
  /** Stores an ended session of the change; returns its id. */
  storeSession(projectId: ProjectId, changeId: ChangeId): Promise<SessionId>;
  /** Publishes the events, as a service does after its write. */
  publish(events: readonly DomainEvent[]): Promise<void>;
  /** Runs the effects that are due, so what an answer or a message left to them is done. */
  runEffects(): Promise<void>;
};

/** An ended scout session of the change with its survey, so that it can be cited. */
async function storeSurveyedSession(
  sessions: Parameters<typeof addSubagent>[0],
  scouts: Pick<ScoutsService, "open">,
  { projectId, changeId }: Readonly<{ projectId: ProjectId; changeId: ChangeId }>,
): Promise<SessionId> {
  const id = await addSubagent(sessions, projectId, changeId, { kind: "scout" });
  await storeEnded(sessions, id, "closed");
  unwrap(
    await scouts.open({
      id,
      taskId: `fixture:${id}`,
      projectId,
      subject: { kind: "change", changeId },
      dispatcher: idOf("session", "fixture-asker"),
      task: "Survey the rate limiter",
    }),
  );
  return id;
}

/** Binds the request seed ports to the services of an app scope. */
export function requestSeedPorts(
  scope: Resolver,
  handles: Pick<Handles, "forge" | "gates" | "signals" | "clock" | "plans">,
): RequestSeedPorts {
  const { projects, forge, items, steps, docs, orchestrator } = chatSeedPorts(scope, handles);
  const store = scope.resolve(StoreToken);
  const ids = scope.resolve(IdGeneratorToken);
  const clock = { now: () => handles.clock.now(), tick: () => handles.clock.advance(TICK_MS) };
  const sessions = {
    sessions: sqliteSessionRepository(store),
    clock,
    ids,
    tick: async () => clock.tick(),
  };
  return {
    projects,
    forge,
    items,
    steps,
    docs,
    orchestrator,
    requests: scope.resolve(RequestsToken),
    answers: scope.resolve(UserAnswersToken),
    specs: { changes: scope.resolve(ChangesToken), docs: scope.resolve(DurableDocsToken) },
    changes: scope.resolve(ChangesToken),
    drafts: scope.resolve(DurableDocsToken),
    shapings: scope.resolve(ShapingsToken),
    ids,
    clock,
    units: sqliteUnitRepositories(store),
    runs: createRunRepository(store),
    checkPlan: (changeId) => void handles.plans.add(changeId),
    storeSession: (projectId, changeId) =>
      storeSurveyedSession(sessions, scope.resolve(ScoutsToken), { projectId, changeId }),
    publish: (events) => publish(scope, events),
    runEffects: () => scope.resolve(EffectDispatcherToken).wake(),
  };
}
