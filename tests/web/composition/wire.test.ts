import { describe, expect, test } from "bun:test";
import {
  ManualClock,
  noopLogger,
  InMemoryEventBus,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { projectsMigrations } from "@livespec/projects";
import { createTestStore } from "@livespec/store/testing";
import {
  AppSettingsToken,
  ClockToken,
  IdGeneratorToken,
  ProjectsToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";

describe("wireApp", () => {
  test("container from fakes", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: [projectsMigrations] });
    const clock = new ManualClock(new Date(0));
    const bus = new InMemoryEventBus();
    const app = wireApp({
      bus,
      store: ts.db,
      clock,
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
    });
    expect(app.resolve(ClockToken)).toBe(clock);
    expect(app.resolve(IdGeneratorToken).next("change") as string).toBe("change-1");
    await app.resolve(AppSettingsToken).ensure("/home/u");
    const added = await app.resolve(ProjectsToken).add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    expect(added.ok).toBe(true);
    expect(bus.published[0]?.type).toBe("project.added");
    await app.dispose();
  });

  test("store is closed last", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: [projectsMigrations] });
    const order: string[] = [];
    const destroy = ts.db.destroy.bind(ts.db);
    ts.db.destroy = async () => {
      order.push("store");
      await destroy();
    };
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: { ...noopLogger, close: () => void order.push("logger") },
      tracer: noopTracer,
    });
    await app.dispose();
    expect(order).toEqual(["logger", "store"]);
    await expect(ts.db.selectFrom("store_effects").selectAll().execute()).rejects.toThrow();
  });
});
