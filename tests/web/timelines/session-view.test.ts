import { describe, expect, test } from "bun:test";
import {
  activityLabel,
  activityScroll,
  lineCounts,
  sessionFields,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";

const started = "2026-01-01T10:00:00.000Z";
const at = (minutes: number) => Date.parse(started) + minutes * 60_000;
const body = { role: "main", state: "running", startedAt: started } as const;

describe("sessionFields", () => {
  test("lists role, state, agent, model, effort and run time", () => {
    const fields = sessionFields({ ...body, agent: "pi", model: "sonnet", effort: "high" }, at(12));
    expect(fields.map((f) => [f.label, f.value])).toEqual([
      ["Role", "main"],
      ["State", "running"],
      ["Agent", "pi"],
      ["Model", "sonnet"],
      ["Effort", "high"],
      ["Run time", "12m"],
    ]);
  });
  test("an unrecorded value reads None; a run under a minute says so", () => {
    expect(sessionFields(body, at(0)).map((f) => f.value)).toEqual([
      "main",
      "running",
      "None",
      "None",
      "None",
      "under 1m",
    ]);
  });
  test("the run time of an ended session stops at its end", () => {
    const ended = { ...body, endedAt: new Date(at(120)).toISOString() };
    expect(sessionFields(ended, at(5000)).at(-1)?.value).toBe("2h");
  });
});

test("lineCounts counts the added and removed lines", () => {
  expect(lineCounts({ added: 3, removed: 1 })).toBe("+3 -1");
});

test("activityLabel names the rows that are not the agent's own words", () => {
  expect(activityLabel("message")).toBeUndefined();
  expect(activityLabel("tool-call")).toBe("Tool call");
  expect(activityLabel("warning")).toBe("Warning");
  expect(activityLabel("permission")).toBe("Permission");
  expect(activityLabel("effort")).toBe("Effort");
});

describe("activityScroll", () => {
  const seen = { opened: true, atEnd: false, prepended: false };
  test("opening shows the end", () => {
    expect(activityScroll({ ...seen, opened: false })).toBe("end");
  });
  test("older rows keep the reader's place, even at the end", () => {
    expect(activityScroll({ ...seen, prepended: true })).toBe("keep");
    expect(activityScroll({ ...seen, prepended: true, atEnd: true })).toBe("keep");
  });
  test("new rows follow only a reader at the end", () => {
    expect(activityScroll({ ...seen, atEnd: true })).toBe("end");
    expect(activityScroll(seen)).toBe("stay");
  });
});
