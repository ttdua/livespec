import { describe, expect, test } from "bun:test";
import { EVENT_TYPES, idOf, type EventType, type ProjectId } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import {
  createTimelineStamps,
  type TimelineStamps,
} from "../../../apps/web/src/lib/features/timelines/server/timeline-stamps.ts";
import { liveValue } from "../../../apps/web/src/lib/server/live/live-value.ts";

const P = idOf("project", "p1");
const Q = idOf("project", "p2");
const C = idOf("change", "c1");
const S = idOf("shaping", "sh1");
const X = idOf("session", "x1");
let n = 0;

function publish(
  bus: InMemoryEventBus,
  type: EventType,
  payload: Readonly<Record<string, unknown>> = {},
  projectId: ProjectId = P,
) {
  n += 1;
  return bus.publish([
    { id: idOf("event", `e${n}`), type, occurredAt: new Date(0), projectId, payload },
    // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- test fixture: only the ids matter to the stamps
  ] as never);
}

const stampsOf = (stamps: TimelineStamps, projectId = P) => ({
  change: stamps.change(C, projectId),
  otherChange: stamps.change(idOf("change", "c2"), projectId),
  shaping: stamps.shaping(S, projectId),
  otherShaping: stamps.shaping(idOf("shaping", "sh2"), projectId),
  session: stamps.session(X, projectId),
  otherSession: stamps.session(idOf("session", "x2"), projectId),
  activity: stamps.activity(X),
  otherActivity: stamps.activity(idOf("session", "x2")),
});
type Counter = keyof ReturnType<typeof stampsOf>;

const CHANGES: readonly Counter[] = ["change", "otherChange"];
const SHAPINGS: readonly Counter[] = ["shaping", "otherShaping"];
const SESSIONS: readonly Counter[] = ["session", "otherSession"];
const EVERY: readonly Counter[] = [...CHANGES, ...SHAPINGS, ...SESSIONS];
const PAYLOAD = { changeId: C, shapingId: S, sessionId: X };

/** The counters each event bumps (design D2); any other event bumps none. */
function bumpedBy(type: EventType): readonly Counter[] {
  if (/^(change|request)\./.test(type)) return EVERY;
  if (type.startsWith("shaping.")) return [...SHAPINGS, ...SESSIONS];
  if (type === "project.settings-changed") return [...CHANGES, ...SESSIONS];
  if (type === "chat.message-posted") return SHAPINGS;
  if (type === "units.changed" || type === "reviews.changed") return ["change", ...SESSIONS];
  if (type === "doc.delta-changed") return ["change"];
  if (type === "shipment.changed" || type === "pull-request.checks-changed") {
    return [...CHANGES, ...SESSIONS];
  }
  if (type === "scouts.changed") return EVERY;
  if (type === "session.activity") return ["activity"];
  const ownSession = ["input.queued", "input.state-changed"];
  return ownSession.includes(type) ? ["session"] : [];
}

describe("timeline stamps", () => {
  for (const type of EVENT_TYPES.filter((t) => t !== "session.state-changed")) {
    test(`${type} bumps the counters of design D2`, async () => {
      const bus = new InMemoryEventBus();
      const stamps = createTimelineStamps(bus, "e");
      await publish(bus, type, PAYLOAD);
      const bumped = Object.entries(stampsOf(stamps)).filter(
        ([, stamp]) => stamp !== "e.0" && stamp !== 0,
      );
      expect(bumped.map(([name]) => name).toSorted()).toEqual([...bumpedBy(type)].toSorted());
    });
  }

  test("a session state bumps the session and the one subject it works for", async () => {
    const bus = new InMemoryEventBus();
    const stamps = createTimelineStamps(bus, "e");
    await publish(bus, "session.state-changed", { sessionId: X, state: "idle", changeId: C });
    expect(stampsOf(stamps)).toMatchObject({ change: "e.1", shaping: "e.0", session: "e.1" });
    await publish(bus, "session.state-changed", { sessionId: X, state: "idle", shapingId: S });
    expect(stampsOf(stamps)).toMatchObject({ change: "e.1", shaping: "e.1", session: "e.2" });
  });

  test("events of another project leave the versions unchanged", async () => {
    const bus = new InMemoryEventBus();
    const stamps = createTimelineStamps(bus, "e");
    const before = stampsOf(stamps);
    const other = { changeId: "c9", shapingId: "sh9", sessionId: "x9" };
    for (const type of EVENT_TYPES) await publish(bus, type, other, Q);
    expect(stampsOf(stamps)).toEqual(before);
  });

  test("two epochs never share a stamp", () => {
    const bus = new InMemoryEventBus();
    const [a, b] = [createTimelineStamps(bus, "a"), createTimelineStamps(bus, "b")];
    expect(a.change(C, P)).not.toBe(b.change(C, P));
  });
});

describe("watch", () => {
  test("signals for the item and its project-wide events, until released", async () => {
    const bus = new InMemoryEventBus();
    const stamps = createTimelineStamps(bus, "e");
    let signals = 0;
    const off = stamps.watch({ kind: "change", id: C }, () => (signals += 1));
    await publish(bus, "units.changed", { changeId: C });
    await publish(bus, "change.merged", { changeId: "c2" });
    expect(signals).toBe(2);
    await publish(bus, "units.changed", { changeId: "c2" });
    await publish(bus, "session.activity", { sessionId: X });
    expect(signals).toBe(2);
    off();
    await publish(bus, "units.changed", { changeId: C });
    expect(signals).toBe(2);
  });

  test.each(["shipment.changed", "pull-request.checks-changed"] as const)(
    "open change and session dialogs follow %s of every change of their project",
    async (type) => {
      const bus = new InMemoryEventBus();
      const stamps = createTimelineStamps(bus, "e");
      const seen: string[] = [];
      stamps.watch({ kind: "change", id: C }, () => seen.push(stamps.change(C, P)));
      stamps.watch({ kind: "session", id: X }, () => seen.push(stamps.session(X, P)));
      stamps.watch({ kind: "shaping", id: S }, () => seen.push(stamps.shaping(S, P)));
      await publish(bus, type, { changeId: "c2" });
      expect(seen).toEqual(["e.1", "e.1"]);
    },
  );

  test("one listener watching two items is released one item at a time", async () => {
    const bus = new InMemoryEventBus();
    const stamps = createTimelineStamps(bus, "e");
    let signals = 0;
    const listener = () => (signals += 1);
    const off = stamps.watch({ kind: "change", id: C }, listener);
    stamps.watch({ kind: "change", id: C }, listener);
    off();
    await publish(bus, "units.changed", { changeId: C });
    expect(signals).toBe(1);
  });

  test("a stream that re-reads after an event sees the bumped stamp", async () => {
    const bus = new InMemoryEventBus();
    const stamps = createTimelineStamps(bus, "e");
    const abort = new AbortController();
    const stream = liveValue(
      async () => String(stamps.activity(X)),
      (onSignal) => stamps.watch({ kind: "session", id: X }, onSignal),
      abort.signal,
    );
    expect((await stream.next()).value).toBe("0");
    const next = stream.next();
    await publish(bus, "session.activity", { sessionId: X });
    expect((await next).value).toBe("1");
    abort.abort();
    expect((await stream.next()).done).toBe(true);
  });

  test("dispose stops counting and signalling", async () => {
    const bus = new InMemoryEventBus();
    const stamps = createTimelineStamps(bus, "e");
    let signals = 0;
    stamps.watch({ kind: "change", id: C }, () => (signals += 1));
    stamps.dispose();
    await publish(bus, "change.paused", { changeId: C });
    expect([stamps.change(C, P), signals]).toEqual(["e.0", 0]);
  });
});
