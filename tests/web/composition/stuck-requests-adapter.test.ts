import { afterEach, describe, expect, test } from "bun:test";
import {
  changesMigrations,
  sqliteChangeRepositories,
  type Change,
  type ChangeUnits,
} from "@livespec/changes";
import { idOf } from "@livespec/contracts";
import { ManualClock, SequentialIdGenerator, noopTracer } from "@livespec/contracts/fakes";
import { requestsMigrations, sqliteRequestRepositories } from "@livespec/requests";
import { createTestStore } from "@livespec/store/testing";
import { changeUnitsOf } from "../../../apps/web/src/lib/server/composition/change-units.ts";
import { stuckRequestsOf } from "../../../apps/web/src/lib/server/composition/requests-adapters.ts";
import type { AppDatabase } from "../../../apps/web/src/lib/server/composition/tokens.ts";

const P = idOf("project", "p-1");
const C = idOf("change", "c-1");

const started: Change = {
  id: C,
  projectId: P,
  name: "per-ip-cap",
  createdAt: new Date(0),
  priority: "high",
  dependsOn: [],
  context: { summary: "s", references: [], notes: [] },
  state: {
    stage: "started",
    pin: { packId: "pk", versionId: "v-1", number: 1 },
    phase: { phaseId: "build", kind: "build", iteration: 4 },
    paused: false,
    mainSessionOpened: false,
    startedAt: new Date(0),
    changeIterations: 3,
    leftPlan: true,
    phaseIterations: {},
  },
  version: 3,
};

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function setup() {
  const store = await createTestStore<AppDatabase>({
    modules: [changesMigrations, requestsMigrations],
  });
  disposers.push(() => store.dispose());
  await sqliteChangeRepositories(store.db).insert(started);
  const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
  const ids = new SequentialIdGenerator();
  const units = changeUnitsOf({
    store: store.db,
    clock,
    ids,
    requests: {
      repos: sqliteRequestRepositories,
      clock,
      ids,
      tracer: noopTracer,
    },
  });
  return { units, requests: sqliteRequestRepositories(store.db) };
}

const raise = (units: ChangeUnits, changeId = C) =>
  units.transact((_unit, { stuck }) => stuck.raise({ changeId, iterations: 3, reason: "cap" }));

describe("Stuck requests of changeUnitsOf", () => {
  test("raising in the transaction stores the request of the change", async () => {
    const h = await setup();
    const { value, events } = await raise(h.units);
    const { id } = value;
    expect(value.was).toBe("first");
    expect((await raise(h.units)).value).toEqual({ id, was: "stored" });
    expect(await h.requests.get(id)).toMatchObject({
      kind: "stuck",
      projectId: P,
      subject: { kind: "change", changeId: C },
      origin: { phaseId: "build", phaseKind: "build", iteration: 4 },
      content: { evidence: [{ kind: "change", id: C, version: 3 }] },
    });
    expect((await h.requests.byKey(P, "stuck:c-1:3"))?.id).toBe(id);
    expect(events).toMatchObject([{ type: "request.opened", payload: { requestId: id } }]);
  });

  test("work that throws after the raise leaves no request", async () => {
    const h = await setup();
    const run = h.units.transact(async (_unit, { stuck }) => {
      await stuck.raise({ changeId: C, iterations: 3, reason: "cap" });
      throw new Error("boom");
    });
    await expect(run).rejects.toThrow("boom");
    expect(await h.requests.listWaiting(P)).toEqual([]);
  });

  test("an unknown change rejects", async () => {
    const h = await setup();
    await expect(raise(h.units, idOf("change", "nope"))).rejects.toThrow("unknown change nope");
  });
});

describe("stuckRequestsOf", () => {
  test("latest is the newest request stored for that change and count", async () => {
    const id = idOf("request", "r-1");
    const stuck = stuckRequestsOf({
      iterationStuck: async (changeId, iterations) =>
        changeId === C && iterations === 3 ? { id, answer: "allowing" } : undefined,
    });
    expect(await stuck.latest({ changeId: C, iterations: 3 })).toEqual({ id, answer: "allowing" });
    expect(await stuck.latest({ changeId: C, iterations: 6 })).toBeUndefined();
  });
});
