import {
  idOf,
  ok,
  type LogFields,
  type Logger,
  type ProjectId,
  type RepoRef,
  type SpanAttributes,
  type TimerHandle,
  type Tracer,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryForge,
  ManualClock,
  ManualTimers,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import type { ForgeItemRef } from "@livespec/references";
import type { ModuleMigrations } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { ForgeItemAnswer } from "../../src/domain/forge-item.ts";
import {
  createForgeItemsService,
  type ForgeItemsDb,
  type ForgeItemsServiceDeps,
} from "../../src/server/forge-items-service.ts";
import type { ForgeItemsForge } from "../../src/server/ports.ts";
import { forgeItemsMigrations } from "../../src/store/migrations.ts";

export const P1 = idOf("project", "p1");
export const P2 = idOf("project", "p2");

export const issue = (number: number): ForgeItemRef => ({ kind: "issue", number });
export const pullRequest = (number: number): ForgeItemRef => ({ kind: "pull-request", number });

export const statusOf = (answers: readonly ForgeItemAnswer[]) => answers.map((a) => a.status);
export const stateOf = (answers: readonly ForgeItemAnswer[]) => {
  const [first] = answers;
  return first?.status === "known" ? first.item.state : first?.status;
};

export const repoOf = (projectId: ProjectId): RepoRef => ({
  host: "forge.test",
  owner: "o",
  name: projectId,
});

export type RecordedLog = { msg: string; fields: LogFields | undefined };

function recordingLogger(logs: RecordedLog[]): Logger {
  const record = (msg: string, fields?: LogFields) => void logs.push({ msg, fields });
  return { ...noopLogger, warn: record, error: record };
}

type RecordedSpan = { name: string; attributes: SpanAttributes | undefined };

function recordingTracer(spans: RecordedSpan[]): Tracer {
  return {
    span: (name, fn, attributes) => {
      spans.push({ name, attributes });
      return noopTracer.span(name, fn);
    },
  };
}

/** `ManualTimers` that also keeps the delay of every timer armed. */
function recordingTimers(): ManualTimers & { readonly delays: number[] } {
  const timers = new ManualTimers();
  const delays: number[] = [];
  const arm = timers.setTimeout.bind(timers);
  return Object.assign(timers, {
    delays,
    setTimeout: (fn: () => void, ms: number): TimerHandle => {
      delays.push(ms);
      return arm(fn, ms);
    },
  });
}

/** A migrated store and the service over `forge`. */
export async function setupService(
  forge: ForgeItemsForge,
  extraModules: readonly ModuleMigrations[] = [],
) {
  const store = await createTestStore<ForgeItemsDb>({
    modules: [forgeItemsMigrations, ...extraModules],
  });
  const clock = new ManualClock(new Date("2027-01-06T10:00:00Z"));
  const timers = recordingTimers();
  const bus = new InMemoryEventBus();
  const logs: RecordedLog[] = [];
  const spans: RecordedSpan[] = [];
  const deps: ForgeItemsServiceDeps = {
    db: store.db,
    forge,
    clock,
    timers,
    ids: new SequentialIdGenerator(),
    bus,
    logger: recordingLogger(logs),
    tracer: recordingTracer(spans),
  };
  const service = createForgeItemsService(deps);
  return {
    store,
    deps,
    service,
    clock,
    timers,
    bus,
    logs,
    spans,
    published: () =>
      bus.published.flatMap((e) =>
        e.type === "forge-item.changed" ? [{ projectId: e.projectId, ...e.payload }] : [],
      ),
    dispose: async () => {
      await service.close();
      await store.dispose();
    },
  };
}

/** The service over an `InMemoryForge` holding one repository for each of `P1` and `P2`. */
export async function setupInMemory() {
  const clock = new ManualClock(new Date("2027-01-06T10:00:00Z"));
  const forge = new InMemoryForge({ marker: "<!-- m -->", clock });
  for (const projectId of [P1, P2]) {
    forge.addRepository({ repo: repoOf(projectId), defaultBranch: "main", private: false });
  }
  const reads: (readonly number[])[] = [];
  const h = await setupService({
    forProject: async (projectId) =>
      ok({
        repo: repoOf(projectId),
        forge: {
          getItems: (repo, numbers) => {
            reads.push(numbers);
            return forge.getItems(repo, numbers);
          },
        },
      }),
  });
  const seed = (
    number: number,
    title = `Item ${number}`,
    kind: ForgeItemRef["kind"] = "issue",
    projectId = P1,
  ) => forge.seedItem(repoOf(projectId), { number, kind, title, state: "open" });
  return { ...h, forge, reads, seed, repo: repoOf(P1) };
}
