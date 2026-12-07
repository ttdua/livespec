import { describe, expect, test } from "bun:test";
import {
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { createTestStore } from "@livespec/store/testing";
import {
  createSentryTracer,
  noopPropagator,
  noopWebTelemetry,
  type DaemonTelemetry,
} from "@livespec/telemetry";
import { createRecordingSentry } from "@livespec/telemetry/testing";
import {
  ClockToken,
  IdGeneratorToken,
  TracePropagatorToken,
  TracerToken,
  WebTelemetryToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";

describe("wireApp", () => {
  test("container from fakes", async () => {
    await using ts = await createTestStore<AppDatabase>();
    const clock = new ManualClock(new Date(0));
    const app = wireApp({
      store: ts.db,
      clock,
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
    });
    expect(app.resolve(ClockToken)).toBe(clock);
    expect(app.resolve(IdGeneratorToken).next("change") as string).toBe("change-1");
    await app.dispose();
  });

  test("store is closed last", async () => {
    await using ts = await createTestStore<AppDatabase>();
    const order: string[] = [];
    const destroy = ts.db.destroy.bind(ts.db);
    ts.db.destroy = async () => {
      order.push("store");
      await destroy();
    };
    const app = wireApp({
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

describe("wireApp telemetry", () => {
  const fakeTelemetry = (order: string[]): DaemonTelemetry => {
    const api = createRecordingSentry();
    return {
      api,
      tracer: createSentryTracer(api),
      web: { ...noopWebTelemetry, enabled: true },
      propagator: { inject: () => ({ "sentry-trace": "x" }) },
      close: async () => void order.push("telemetry"),
    };
  };

  test("telemetry is closed after the logger and before the store", async () => {
    await using ts = await createTestStore<AppDatabase>();
    const order: string[] = [];
    const destroy = ts.db.destroy.bind(ts.db);
    ts.db.destroy = async () => {
      order.push("store");
      await destroy();
    };
    const telemetry = fakeTelemetry(order);
    const app = wireApp({
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: { ...noopLogger, close: () => void order.push("logger") },
      tracer: noopTracer,
      telemetry,
    });
    expect(app.resolve(TracerToken)).toBe(telemetry.tracer);
    expect(app.resolve(WebTelemetryToken)).toBe(telemetry.web);
    expect(app.resolve(TracePropagatorToken)).toBe(telemetry.propagator);
    await app.dispose();
    expect(order).toEqual(["logger", "telemetry", "store"]);
  });

  test("without telemetry the web telemetry and propagator are no-ops", async () => {
    await using ts = await createTestStore<AppDatabase>();
    const app = wireApp({
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
    });
    expect(app.resolve(TracerToken)).toBe(noopTracer);
    expect(app.resolve(WebTelemetryToken)).toBe(noopWebTelemetry);
    expect(app.resolve(TracePropagatorToken)).toBe(noopPropagator);
    await app.dispose();
  });
});
