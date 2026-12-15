import { describe, expect, test } from "bun:test";
import { createPhaseTimer } from "./support.ts";

const clockAt = (...times: number[]) => {
  let i = 0;
  return () => times[Math.min(i++, times.length - 1)] ?? 0;
};

describe("phase timer", () => {
  test("a run under the threshold reports nothing", () => {
    const timer = createPhaseTimer({ thresholdMs: 1000, now: clockAt(0, 10, 300, 900) });
    timer.mark("compose");
    timer.mark("reset");
    expect(timer.report()).toBeUndefined();
  });

  test("a run over the threshold lists every phase with its duration, the last one up to the report", () => {
    const timer = createPhaseTimer({ thresholdMs: 1000, now: clockAt(0, 10, 300, 5300, 5968) });
    timer.mark("compose");
    timer.mark("wait for 40%");
    timer.mark("afterEach: dispose");
    expect(timer.report()).toBe(
      "5968 ms: setup 10 ms > compose 290 ms > wait for 40% 5000 ms > afterEach: dispose 668 ms",
    );
  });
});
