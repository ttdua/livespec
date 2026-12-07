import { describe, expect, test } from "bun:test";
import { CAPABILITY_TAGS } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import {
  describeClockContract,
  describeLoggerContract,
  describeTracerContract,
} from "@livespec/contracts/testing";
import { noopLogger, noopTracer, systemClock } from "@livespec/contracts/system";

describe("contracts entries", () => {
  test("resolve and expose their members", () => {
    expect(CAPABILITY_TAGS.length).toBe(14);
    expect(new ManualClock(new Date(0)).now().getTime()).toBe(0);
  });
});

describeClockContract("entries", () => ({ clock: systemClock }));
describeLoggerContract("entries", () => ({ logger: noopLogger }));
describeTracerContract("entries", () => ({ tracer: noopTracer }));
