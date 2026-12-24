import { describe, expect, test } from "bun:test";
import {
  activityLabel,
  followingAfter,
  lineCounts,
  scrollTarget,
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
  test("a resting session says so; its run time goes on until it ends", () => {
    const fields = sessionFields({ ...body, state: "resting" }, at(12));
    expect([fields[1]?.value, fields.at(-1)?.value]).toEqual(["resting", "12m"]);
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

describe("followingAfter", () => {
  test("the reader's own scrolling decides by where it ends", () => {
    expect(followingAfter(true, { kind: "scroll", own: false, atEnd: false })).toBe(false);
    expect(followingAfter(false, { kind: "scroll", own: false, atEnd: true })).toBe(true);
  });
  test("a scroll the list made itself changes nothing", () => {
    expect(followingAfter(true, { kind: "scroll", own: true, atEnd: false })).toBe(true);
    expect(followingAfter(false, { kind: "scroll", own: true, atEnd: true })).toBe(false);
  });
  test("unfolding a row stops following", () => {
    expect(followingAfter(true, { kind: "unfold" })).toBe(false);
  });
  test("late growth never stops following, whatever the distance to the end", () => {
    expect(followingAfter(true, { kind: "resize", shrunk: false, atEnd: false })).toBe(true);
    expect(followingAfter(false, { kind: "resize", shrunk: false, atEnd: true })).toBe(false);
  });
  test("folding that leaves the end in view follows again", () => {
    expect(followingAfter(false, { kind: "resize", shrunk: true, atEnd: true })).toBe(true);
    expect(followingAfter(false, { kind: "resize", shrunk: true, atEnd: false })).toBe(false);
  });
});

describe("scrollTarget", () => {
  const place = { scrollTop: 100, scrollHeight: 900, shift: 40 };
  test("following goes to the end", () => {
    expect(scrollTarget({ ...place, following: true })).toBe(900);
  });
  test("a reader elsewhere moves with the row they look at", () => {
    expect(scrollTarget({ ...place, following: false })).toBe(140);
  });
});
