import {
  domainError,
  err,
  idOf,
  type ChangeId,
  type ProjectId,
  type SessionId,
  type ShapingId,
} from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";
import type { Attempt } from "@livespec/fix-loop";
import type { DeltaOp, DocItem } from "@livespec/durable-docs";
import type { Input, InputListScope } from "@livespec/inputs";
import type { PinnedFlow } from "@livespec/packs";
import type { ItemRef, RequestRow } from "@livespec/requests";
import type { RoundView } from "@livespec/reviews";
import type { Survey, SurveySubject } from "@livespec/scouts";
import type { SessionView } from "@livespec/session-pool/server";
import type { UnitView } from "@livespec/units";
import { P1, setupChanges } from "../../../packages/changes/tests/server/test-support.ts";
import { setupShapings } from "../../../packages/shapings/tests/server/test-support.ts";
import { createTimelineStamps } from "../../../apps/web/src/lib/features/timelines/server/timeline-stamps.ts";
import {
  createTimelineService,
  type TimelineServiceDeps,
} from "../../../apps/web/src/lib/features/timelines/server/timeline.service.ts";
import { at, changeId } from "./support.ts";

/** What the modules without an in-memory service here hold; each read filters it by its argument. */
export type ModuleData = {
  units: readonly UnitView[];
  rounds: readonly RoundView[];
  requests: readonly RequestRow[];
  sessions: readonly SessionView[];
  surveys: readonly Survey[];
  inputs: readonly Input[];
  attempts: readonly Attempt[];
  delta: readonly DeltaOp[];
  living: readonly DocItem[];
  flows: () => Promise<readonly PinnedFlow[]>;
};

export const FLOW: PinnedFlow = {
  id: "v2",
  number: 2,
  phaseIds: ["define", "plan", "build", "review", "ship"],
};

export const poolSession = (id: string, over: Partial<SessionView> = {}): SessionView => ({
  id: idOf("session", id),
  projectId: idOf("project", "p1"),
  subject: { kind: "change", id: changeId },
  role: "main",
  generation: 1,
  taskId: `task-of-${id}`,
  phaseKind: null,
  state: "idle",
  model: { agentId: idOf("agent", "agent-a"), modelId: "model-a" },
  effort: "high",
  createdAt: at(1),
  endedAt: null,
  endReason: null,
  activityVersion: 0,
  held: false,
  current: true,
  ...over,
});

export const inputOf = (session: SessionId, key: string, text: string): Input => ({
  id: idOf("input", `in-${key}`),
  projectId: idOf("project", "p1"),
  sessionId: session,
  class: "instruction",
  text,
  idempotencyKey: key,
  state: "read",
  position: 1,
  enqueuedAt: at(1),
});

const isAbout = (
  subject: RequestRow["subject"] | SurveySubject,
  ref: ItemRef | SurveySubject,
): boolean => {
  if (subject.kind === "shaping") {
    return ref.kind === "shaping" && ref.shapingId === subject.shapingId;
  }
  return ref.kind === "change" && ref.changeId === subject.changeId;
};

/** Every method of `service` that is called adds one to `calls["<name>.<method>"]`. */
function counted<T extends object>(name: string, service: T, calls: Record<string, number>): T {
  return new Proxy(service, {
    get(target, key, receiver) {
      const member: unknown = Reflect.get(target, key, receiver);
      if (typeof member !== "function") return member;
      return (...args: readonly unknown[]): unknown => {
        const id = `${name}.${String(key)}`;
        calls[id] = (calls[id] ?? 0) + 1;
        return Reflect.apply(member, target, args);
      };
    },
  });
}

/** The timeline service over the real changes and Shapings services and `data` for the rest. */
export async function setupTimelines(over: Partial<TimelineServiceDeps> = {}) {
  const ch = await setupChanges();
  const sh = await setupShapings();
  const data: ModuleData = {
    units: [],
    rounds: [],
    requests: [],
    sessions: [],
    surveys: [],
    inputs: [],
    attempts: [],
    delta: [],
    living: [],
    flows: async () => [FLOW],
  };
  const calls: Record<string, number> = {};
  const stamps = createTimelineStamps(ch.bus, "e");
  const deps: TimelineServiceDeps = {
    changes: counted("changes", ch.service, calls),
    shapings: counted("shapings", sh.service, calls),
    units: counted(
      "units",
      {
        listUnits: async (id: ChangeId) => ({
          plan: undefined,
          budget: 3,
          units: data.units.filter((u) => u.changeId === id),
          coverage: [],
          gaps: [],
        }),
      },
      calls,
    ),
    reviews: counted(
      "reviews",
      {
        listFindings: async (id: ChangeId) => data.rounds.filter((r) => r.changeId === id),
      },
      calls,
    ),
    requests: counted(
      "requests",
      {
        listByItem: async (projectId: ProjectId, ref: ItemRef) =>
          projectId === P1 ? data.requests.filter((r) => isAbout(r.subject, ref)) : [],
      },
      calls,
    ),
    docs: counted(
      "docs",
      {
        delta: async (id: ChangeId) => data.delta.filter((op) => op.changeId === id),
        living: async (projectId: ProjectId) => (projectId === P1 ? data.living : []),
      },
      calls,
    ),
    packs: counted(
      "packs",
      {
        flows: async (ids: readonly string[]) =>
          (await data.flows()).filter((flow) => ids.includes(flow.id)),
      },
      calls,
    ),
    pool: counted(
      "pool",
      {
        session: async (id: SessionId) => data.sessions.find((s) => s.id === id),
        listSessions: async (q: { changeId: ChangeId } | { shapingId: ShapingId }) =>
          data.sessions.filter((s) =>
            "changeId" in q
              ? s.subject.kind === "change" && s.subject.id === q.changeId
              : s.subject.kind === "shaping" && s.subject.id === q.shapingId,
          ),
        latestActivity: async () => [],
        activityDetail: async () => undefined,
      },
      calls,
    ),
    scouts: counted(
      "scouts",
      {
        listBySubject: async (subject: SurveySubject) =>
          data.surveys.filter((s) => isAbout(s.subject, subject)),
      },
      calls,
    ),
    inputs: counted(
      "inputs",
      {
        list: async (scope: InputListScope) =>
          data.inputs.filter((i) => "sessionId" in scope && i.sessionId === scope.sessionId),
      },
      calls,
    ),
    fixLoop: counted(
      "fixLoop",
      { attempts: async (id: ChangeId) => data.attempts.filter((a) => a.changeId === id) },
      calls,
    ),
    orchestrator: counted(
      "orchestrator",
      { listMessages: async () => err(domainError("invalid-cursor", "unused")) },
      calls,
    ),
    stamps,
    logger: noopLogger,
    ...over,
  };
  return {
    ch,
    sh,
    data,
    calls,
    stamps,
    service: createTimelineService(deps),
    /** The calls made while `run` runs. */
    async callsOf(run: () => Promise<unknown>): Promise<Readonly<Record<string, number>>> {
      for (const key of Object.keys(calls)) delete calls[key];
      await run();
      return { ...calls };
    },
    async dispose() {
      stamps.dispose();
      await ch.dispose();
      await sh.dispose();
    },
  };
}

export type TimelinesHarness = Awaited<ReturnType<typeof setupTimelines>>;
