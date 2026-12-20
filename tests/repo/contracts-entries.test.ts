import { describe, expect, test } from "bun:test";
import { CAPABILITY_TAGS } from "@livespec/contracts";
import { ManualClock, ManualTimers } from "@livespec/contracts/fakes";
import {
  describeClockContract,
  describeLoggerContract,
  describeTimersContract,
  describeTracerContract,
} from "@livespec/contracts/testing";
import { noopLogger, noopTracer, systemClock, systemTimers } from "@livespec/contracts/system";
import * as root from "@livespec/contracts";
import * as app from "@livespec/contracts/app";

describe("contracts entries", () => {
  test("resolve and expose their members", () => {
    expect(CAPABILITY_TAGS.length).toBe(14);
    expect(new ManualClock(new Date(0)).now().getTime()).toBe(0);
    expect(new ManualTimers().pending()).toBe(0);
  });
});

test("app helpers stay off the root entry", () => {
  expect("traced" in root).toBe(false);
  expect("publishAfterCommit" in root).toBe(false);
  expect(Object.keys(app).toSorted()).toEqual(["publishAfterCommit", "traced"]);
});

describeClockContract("entries", () => ({ clock: systemClock }));
describeLoggerContract("entries", () => ({ logger: noopLogger }));
describeTracerContract("entries", () => ({ tracer: noopTracer }));
describeTimersContract("entries", () => ({
  timers: systemTimers,
  bringDue: () => new Promise((resolve) => setTimeout(resolve, 5)),
}));
