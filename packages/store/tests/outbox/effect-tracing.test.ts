import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Span, SpanAttributes, Tracer } from "@livespec/contracts";
import { createTestStore, type TestStore } from "../testing";
import { transact } from "../../src/transaction";
import { createEffectDispatcher } from "../../src/outbox/effect-dispatcher";
import type { OutboxTables } from "../../src/outbox/schema";
import { createFakeClock } from "./test-support";

interface RecordedSpan {
  readonly name: string;
  readonly attributes: SpanAttributes | undefined;
  readonly errors: unknown[];
}

function createRecordingTracer(): { tracer: Tracer; spans: RecordedSpan[] } {
  const spans: RecordedSpan[] = [];
  const tracer: Tracer = {
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const recorded: RecordedSpan = { name, attributes, errors: [] };
      spans.push(recorded);
      return fn({
        setAttribute: () => {},
        recordError: (error) => recorded.errors.push(error),
      });
    },
  };
  return { tracer, spans };
}

let store: TestStore<OutboxTables>;

beforeEach(async () => {
  store = await createTestStore();
});

afterEach(async () => {
  await store.dispose();
});

test("wraps each handler attempt in an outbox.effect span", async () => {
  const clock = createFakeClock(1_000_000);
  const { tracer, spans } = createRecordingTracer();
  let calls = 0;
  const dispatcher = createEffectDispatcher({
    db: store.db,
    clock,
    tracer,
    backoff: { baseMs: 1000, maxMs: 60000 },
    onFailed: () => {},
    onError: () => {},
    handlers: {
      "forge.comment": async () => {
        calls++;
        if (calls === 1) throw new Error("down");
      },
    },
  });
  const result = await transact(store.db, clock, (uow) =>
    uow.enqueueEffect({
      kind: "forge.comment",
      idempotencyKey: "secret-key",
      payload: { body: "secret-payload" },
    }),
  );
  const added = result.value;
  if (!added.added) throw new Error("effect not added");

  await dispatcher.runDue();
  clock.advance(60_000);
  await dispatcher.runDue();

  expect(spans.map((s) => s.name)).toEqual(["outbox.effect", "outbox.effect"]);
  for (const span of spans) {
    expect(span.attributes).toEqual({
      "effect.id": added.effect.id,
      "effect.kind": "forge.comment",
    });
  }
  expect(spans[0]?.errors).toHaveLength(1);
  expect(spans[0]?.errors).toEqual([new Error("down")]);
  expect(spans[1]?.errors).toEqual([]);
  expect(JSON.stringify(spans)).not.toContain("secret");
});
