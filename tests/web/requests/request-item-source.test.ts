import { describe, expect, test } from "bun:test";
import { idOf, type EventType, type RequestId } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { formatChip } from "@livespec/references";
import { createUserAnswers } from "@livespec/requests/user";
import {
  doc,
  must,
  question,
  setupRequests,
} from "../../../packages/requests/tests/server/test-support.ts";
import { createRequestItemSource } from "../../../apps/web/src/lib/features/requests/server/request-item-source.ts";
import { createRequestViews } from "../../../apps/web/src/lib/features/requests/server/request-views.service.ts";

const publish = (bus: InMemoryEventBus, type: EventType) =>
  bus.publish([
    {
      id: idOf("event", `e-${type}`),
      type,
      occurredAt: new Date(0),
      projectId: idOf("project", "other"),
      payload: {},
    },
    // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- test fixture: payload content is irrelevant here
  ] as never);

const noViews = { item: async () => null, version: async () => null };

/** The signals of one watch after publishing `types`. */
async function signals(types: readonly EventType[], released = false): Promise<number> {
  const bus = new InMemoryEventBus();
  let fired = 0;
  const off = createRequestItemSource(noViews, bus).watch("rq-1", () => (fired += 1));
  if (released) off();
  for (const type of types) await publish(bus, type);
  return fired;
}

const WAKING: readonly EventType[] = [
  "request.message-posted",
  "doc.version-created",
  "units.changed",
  "reviews.changed",
  "forge-item.changed",
  "shaping.step-recorded",
];

describe("request item source", () => {
  test("loads the ask as plain text with the loaded version", async () => {
    const h = await setupRequests();
    try {
      const views = createRequestViews({ requests: h.service, answers: createUserAnswers(h.deps) });
      const source = createRequestItemSource(views, h.bus);
      const ask = `Keep ${formatChip("Per-IP cap", doc())}?`;
      const id: RequestId = must(await h.service.open(question({}, { ask }))).id;

      const item = await source.load(id);

      expect(source.kind).toBe("request");
      expect(item?.title).toBe("Keep Per-IP cap?");
      expect(item?.version).toBeDefined();
      expect(await source.version?.(id)).toBe(item?.version ?? "");
    } finally {
      await h.dispose();
    }
  });

  test("loads the stored request version as the item version, unmoved by a message", async () => {
    const h = await setupRequests();
    try {
      const answers = createUserAnswers(h.deps);
      const source = createRequestItemSource(
        createRequestViews({ requests: h.service, answers }),
        h.bus,
      );
      const id: RequestId = must(await h.service.open(question())).id;
      const opened = await source.load(id);

      must(await answers.discuss(id, "Does the proxy set it?"));
      const discussed = await source.load(id);
      const { contentVersion } = must(await h.service.get(id));
      must(await answers.answer(id, { optionId: "a", notes: "", contentVersion }));
      const answered = await source.load(id);

      const stored = must(await h.service.get(id)).version;
      expect([opened?.itemVersion, discussed?.itemVersion]).toEqual([1, 1]);
      expect(stored).toBeGreaterThan(1);
      expect(answered?.itemVersion).toBe(stored);
    } finally {
      await h.dispose();
    }
  });

  test.each(["request/", "", "nope"])("the id %p is not found", async (id) => {
    const h = await setupRequests();
    try {
      const views = createRequestViews({ requests: h.service, answers: createUserAnswers(h.deps) });
      const source = createRequestItemSource(views, h.bus);

      expect(await source.load(id)).toBeNull();
      expect(await source.version?.(id)).toBeNull();
    } finally {
      await h.dispose();
    }
  });

  test.each(WAKING)("signals on %s", async (type) => {
    expect(await signals([type])).toBe(1);
  });

  test("does not signal on change.paused", async () => {
    expect(await signals(["change.paused"])).toBe(0);
  });

  test("the release removes every subscription", async () => {
    expect(await signals(WAKING, true)).toBe(0);
  });
});
