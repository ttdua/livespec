import { describe, expect, test } from "bun:test";
import { defined } from "../testing/defined.ts";
import type { TimelineEvent } from "@livespec/contracts";
import { milestoneRecord, sessionRecord } from "../testing/tuning-records.ts";
import type { DecisionRecord } from "../../src/domain/records.ts";
import { decidedEvents, mergeTimeline } from "../../src/domain/timeline.ts";

const at = (minute: number): Date => new Date(Date.UTC(2026, 5, 1, 9, minute));
const creation = (minute: number): TimelineEvent => ({
  at: at(minute),
  type: "decided",
  creation: true,
  tier: "broad",
  level: "medium",
});
const later = (minute: number): TimelineEvent => ({
  at: at(minute),
  type: "decided",
  creation: false,
  level: "high",
  triggerKinds: ["gate"],
});
const attempt = (minute: number): TimelineEvent => ({
  at: at(minute),
  type: "attempt",
  round: 1,
  outcome: "red",
});

const turn = (minute: number, text?: string): TimelineEvent => ({
  at: at(minute),
  type: "turn",
  state: "completed",
  toolCalls: 14,
  failedToolCalls: 9,
  ...(text === undefined ? {} : { text }),
});

describe("mergeTimeline", () => {
  test("turn text is cut and marks the timeline", () => {
    const events = [turn(1, "x".repeat(1000))];
    const merged = mergeTimeline([], { events, truncated: false }, false);
    const [event] = merged.events;
    expect(event?.type === "turn" ? event.text?.length : -1).toBe(300);
    expect(merged.truncated).toBe(true);
  });

  test("turns share the bound of the timeline", () => {
    const attempts = Array.from({ length: 18 }, (_, i) => attempt(i + 1));
    const turns = Array.from({ length: 5 }, (_, i) => turn(i + 30));
    const events = [...attempts, ...turns];
    const merged = mergeTimeline([creation(0)], { events, truncated: false }, false);
    expect(merged.events).toEqual([creation(0), ...attempts.slice(4), ...turns]);
    expect(merged.truncated).toBe(true);
  });

  test("orders decisions and outcomes", () => {
    const input: TimelineEvent = { at: at(35), type: "input", inputClass: "chat", text: "go" };
    const review: TimelineEvent = { at: at(40), type: "review", round: 1, findings: 3 };
    const merged = mergeTimeline(
      [creation(0), later(41)],
      {
        events: [attempt(20), input, review],
        truncated: false,
      },
      false,
    );
    expect(merged.events.map((e) => e.type)).toEqual([
      "decided",
      "attempt",
      "input",
      "review",
      "decided",
    ]);
    expect(merged.truncated).toBe(false);
  });

  test("bounded and keeps the creation decision", () => {
    const decided = [creation(0), ...Array.from({ length: 14 }, (_, i) => later(i + 1))];
    const caller = Array.from({ length: 12 }, (_, i) => attempt(i + 20));
    const merged = mergeTimeline(decided, { events: caller, truncated: false }, false);
    expect(merged.events).toHaveLength(20);
    expect(merged.events[0]).toEqual(creation(0));
    expect(merged.events.at(-1)).toEqual(attempt(31));
    expect(merged.truncated).toBe(true);
  });

  test("caller truncation is kept", () => {
    const caller = Array.from({ length: 5 }, (_, i) => attempt(i + 1));
    const merged = mergeTimeline([creation(0)], { events: caller, truncated: true }, false);
    expect(merged.events).toHaveLength(6);
    expect(merged.truncated).toBe(true);
  });

  test("input text is cut", () => {
    const long: TimelineEvent = {
      at: at(1),
      type: "input",
      inputClass: "chat",
      text: "x".repeat(3000),
    };
    const merged = mergeTimeline([], { events: [long], truncated: false }, false);
    const [event] = merged.events;
    expect(event?.type === "input" ? event.text.length : -1).toBe(500);
  });

  test("decided truncation marks the timeline", () => {
    const decided = [creation(0), ...Array.from({ length: 30 }, (_, i) => later(i + 1))];
    const merged = mergeTimeline(decided, undefined, true);
    expect(merged.events).toHaveLength(20);
    expect(merged.events[0]).toEqual(creation(0));
    expect(merged.truncated).toBe(true);
  });

  test("a decision wins a tie with a caller event", () => {
    const merged = mergeTimeline([later(5)], { events: [attempt(5)], truncated: false }, false);
    expect(merged.events.map((e) => e.type)).toEqual(["decided", "attempt"]);
  });

  test("no events gives an empty timeline", () => {
    expect(mergeTimeline([], undefined, false)).toEqual({ events: [], truncated: false });
  });
});

describe("decidedEvents", () => {
  test("creation event from a rules session decision", () => {
    const base = sessionRecord({ entry: "rules" });
    const record: DecisionRecord = {
      ...base,
      tier: { ...defined(base.tier), requested: "broad", used: "deep" },
      effort: { ...defined(base.effort), level: "high" },
    };
    expect(decidedEvents(record, [])).toEqual([
      { at: record.occurredAt, type: "decided", creation: true, tier: "deep", level: "high" },
    ]);
  });

  test("creation event falls back to the answer", () => {
    const base = sessionRecord();
    const { effort: _effort, ...rest } = base;
    const record: DecisionRecord = {
      ...rest,
      tier: { ...defined(base.tier), requested: "broad" },
      answer: { effort: "medium" },
    };
    const [event] = decidedEvents(record, []);
    expect(event).toMatchObject({ creation: true, tier: "broad", level: "medium" });
  });

  test("session record without effort or answer gives no creation event", () => {
    const base = sessionRecord();
    const { effort: _effort, ...rest } = base;
    expect(decidedEvents({ ...rest, answer: null }, [])).toEqual([]);
  });

  test("no session record, no creation event", () => {
    expect(decidedEvents(undefined, [])).toEqual([]);
  });

  test("effort decisions carry level and trigger kinds", () => {
    const record = milestoneRecord({
      sessionId: "s",
      triggers: [
        { kind: "gate", id: "a" },
        { kind: "chat", id: "b" },
      ],
      level: "xhigh",
    });
    expect(decidedEvents(undefined, [record])).toEqual([
      {
        at: record.occurredAt,
        type: "decided",
        creation: false,
        level: "xhigh",
        triggerKinds: ["gate", "chat"],
      },
    ]);
  });
});
