import {
  idOf,
  type ChangeId,
  type CheckRun,
  type LogFields,
  type Logger,
  type RequestId,
  type Span,
  type SpanAttributes,
  type Tracer,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryForge,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
} from "@livespec/contracts/fakes";
import { publishAfterCommit } from "@livespec/contracts/app";
import { createEffectDispatcher, transact, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { Closed } from "../../src/domain/effects.ts";
import type { ShippedPull, Shipment } from "../../src/domain/shipment.ts";
import { createChangeQueue } from "../../src/server/change-queue.ts";
import type { ShipInUnitDeps, ShipmentUnit, ShippingDeps } from "../../src/server/deps.ts";
import { shippingEffectHandlers } from "../../src/server/effect-handlers.ts";
import {
  shipmentAbandonedInUnit,
  shipmentMergedInUnit,
  shipmentReturnedInUnit,
} from "../../src/server/in-unit.ts";
import type {
  ShipChange,
  ShipForge,
  ShipRepo,
  ShipmentRepositoryFactory,
} from "../../src/server/ports.ts";
import { createShippingService, type MergeRequest } from "../../src/server/shipping-service.ts";
import {
  shippingMigrations,
  sqliteShipmentRepositories,
  type ShippingTables,
} from "../../src/store/index.ts";
import {
  FakeShipChanges,
  FakeShipDocs,
  FakeShipForge,
  FakeShipGates,
  FakeShipIssueLinks,
  FakeShipRepo,
} from "../fakes/ports.ts";

export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };
export type RecordedLog = { level: string; msg: string; fields?: LogFields };

export const P1 = idOf("project", "p1");
export const CAP = idOf("change", "chg-cap");
export const OTHER = idOf("change", "chg-other");
export const REPO = { host: "forge.test", owner: "acme", name: "api" };
export const gateId = (n: number): RequestId => idOf("request", `gate-${n}`);

export function recordingTracer(): Tracer & { spans: RecordedSpan[] } {
  const spans: RecordedSpan[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: () => {},
      });
    },
  };
}

export function recordingLogger(): Logger & { logs: RecordedLog[] } {
  const logs: RecordedLog[] = [];
  const at =
    (level: string) =>
    (msg: string, fields?: LogFields): void => {
      logs.push({ level, msg, ...(fields === undefined ? {} : { fields }) });
    };
  const logger: Logger & { logs: RecordedLog[] } = {
    ...noopLogger,
    logs,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}

const shipChange = (id: ChangeId, name: string, summary: string): ShipChange => ({
  id,
  projectId: P1,
  name,
  summary,
  fromShaping: false,
  version: 1,
  stage: "started",
  phase: { id: "ship", kind: "ship", iteration: 1 },
});

/**
 * Change `per-ip-cap` (`CAP`) in `ship` iteration 1 with branch head `c1`, on a real store, and
 * the service over every fake.
 */
export async function setupShipping(
  options: {
    repos?: ShipmentRepositoryFactory;
    /** Replaces the fake repository; `git` of the harness is unused then. */
    repo?: ShipRepo;
    /** Replaces the forge port over the in-memory forge. */
    forge?: (inner: InMemoryForge) => ShipForge;
  } = {},
) {
  const store = await createTestStore<OutboxTables & ShippingTables>({
    modules: [shippingMigrations],
  });
  const clock = new ManualClock(new Date("2027-01-04T10:00:00Z"));
  const forge = new InMemoryForge({ marker: "<!-- livespec -->", clock });
  forge.addRepository({ repo: REPO, defaultBranch: "main", private: true });
  const changes = new FakeShipChanges();
  const gates = new FakeShipGates();
  const docs = new FakeShipDocs();
  const git = new FakeShipRepo();
  const shipForge = new FakeShipForge(forge, REPO);
  const issueLinks = new FakeShipIssueLinks();
  const bus = new InMemoryEventBus();
  const tracer = recordingTracer();
  const logger = recordingLogger();
  const deps: ShippingDeps = {
    db: store.db,
    repos: options.repos ?? sqliteShipmentRepositories,
    changes,
    gates,
    docs,
    repo: options.repo ?? git,
    forge: options.forge?.(forge) ?? shipForge,
    issueLinks,
    queue: createChangeQueue(),
    clock,
    ids: new SequentialIdGenerator(),
    bus,
    logger,
    tracer,
  };
  const names = new Map<ChangeId, string>();
  const addChange = (id: ChangeId, name: string, summary: string, head: string) => {
    names.set(id, name);
    changes.put(shipChange(id, name, summary));
    git.addBranch(id, head);
  };
  addChange(CAP, "per-ip-cap", "Cap requests per IP", "c1");
  git.onPush = (id, head) => forge.setBranchHead(REPO, `livespec/${names.get(id)}`, head);

  git.mergedHeadOf = async (mergeSha) => {
    const pr = await forge.getPullRequest(REPO, Number(mergeSha.replace("squash-", "")));
    return pr.ok && pr.value.mergeSha === mergeSha ? pr.value.headSha : undefined;
  };

  const repo = () => sqliteShipmentRepositories(store.db);
  /** Runs what closing or returning a change does to its shipment, in one unit. */
  const closeInUnit = async <T>(
    id: ChangeId,
    close: (deps: ShipInUnitDeps, unit: ShipmentUnit, r: Closed) => Promise<T>,
  ): Promise<T> => {
    const { value, events } = await transact(store.db, clock, (unit: ShipmentUnit) =>
      close(deps, unit, { projectId: P1, changeId: id }),
    );
    await publishAfterCommit(bus, events, logger);
    return value;
  };
  changes.onMerged = (id) => closeInUnit(id, shipmentMergedInUnit);

  const service = createShippingService(deps);
  const effects = createEffectDispatcher({
    db: store.db,
    handlers: shippingEffectHandlers(deps),
    clock,
    onFailed: () => {},
    onError: (error) => {
      throw error;
    },
  });
  const harness = {
    store,
    deps,
    service,
    clock,
    forge,
    changes,
    gates,
    docs,
    git,
    shipForge,
    issueLinks,
    bus,
    tracer,
    logger,
    repo,
    addChange,
    shipment: (id: ChangeId = CAP) => repo().get(id),
    /** A service with nothing in memory, as after a restart. */
    restart: () => createShippingService({ ...deps, queue: createChangeQueue() }),
    approve: async (n: number, id: ChangeId = CAP) => {
      const phase = (await changes.get(id))?.phase;
      gates.approve(id, gateId(n), phase?.iteration, phase?.id);
      await service.publishApproved(id);
    },
    returnTo: async (phaseId: "define" | "build", id: ChangeId = CAP) => {
      const kind = phaseId === "define" ? "specify" : "build";
      const answer = await closeInUnit(id, shipmentReturnedInUnit);
      if (answer === "done") changes.update(id, { phase: { id: phaseId, kind, iteration: 2 } });
      return answer;
    },
    backToShip: (iteration = 2, id: ChangeId = CAP) =>
      changes.update(id, { phase: { id: "ship", kind: "ship", iteration } }),
    abandon: async (id: ChangeId = CAP) => {
      const answer = await closeInUnit(id, shipmentAbandonedInUnit);
      if (answer === "done") changes.update(id, { stage: "abandoned" });
      return answer;
    },
    setChecks: (checks: CheckRun[], n = 1) => forge.setChecks(REPO, n, checks),
    pullRequest: async (n = 1) => must(await forge.getPullRequest(REPO, n)),
    merge: (patch: Partial<MergeRequest> = {}) =>
      service.merge({ changeId: CAP, actor: "user", headSha: "c1", confirmed: true, ...patch }),
    eventTypes: () => bus.published.map((e) => e.type),
    /** Runs the due effects, as the application's dispatcher does. */
    runEffects: () => effects.runDue(),
    /** Failures in a row and last error of the effects that did not end. */
    openEffects: () =>
      store.db
        .selectFrom("store_effects")
        .select(["kind", "last_error"])
        .where("state", "!=", "done")
        .orderBy("id")
        .execute(),
    addIssue: async (n: number, labels: readonly string[] = []) => {
      forge.seedItem(REPO, { number: n, kind: "issue", title: `Issue ${n}`, state: "open" });
      must(await forge.addLabels(REPO, n, labels));
    },
    issue: async (n: number) => must(await forge.getIssue(REPO, n)),
    dispose: () => store.dispose(),
  };
  return harness;
}

export type Harness = Awaited<ReturnType<typeof setupShipping>>;

type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string } };

export function must<T>(r: Res<T>): T {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
}

export const codeOf = (r: Res<unknown>): string => (r.ok ? "ok" : r.error.code);

export const pullIn = (s: Shipment | undefined): ShippedPull => {
  if (s?.pull === undefined) throw new Error("the shipment has no pull request");
  return s.pull;
};

export const GREEN: CheckRun[] = [{ name: "ci-ok", state: "success", required: true }];
