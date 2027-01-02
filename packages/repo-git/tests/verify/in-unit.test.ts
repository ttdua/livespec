import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type DomainEvent, type VerifyPort } from "@livespec/contracts";
import { transact, type UnitOfWork } from "@livespec/store";
import { verifyRunsInUnit } from "../../src/index.ts";
import type { VerifyDb } from "../../src/verify/types.ts";
import { createHarness, must, request, target, type Harness } from "./harness.ts";

const HANGING = "sleep";

let h: Harness;
afterEach(async () => {
  await h.runner.stop();
  await h.dispose();
});

describe("verifyRunsInUnit", () => {
  test("Same runs as the runner", async () => {
    h = await createHarness({
      port: (scripted): VerifyPort => ({
        run: (req) =>
          req.command === HANGING
            ? new Promise((resolve) => {
                req.signal?.addEventListener("abort", () =>
                  resolve({
                    kind: "cannot-run",
                    reason: "cancelled",
                    durationMs: 0,
                    outputTail: "",
                  }),
                );
              })
            : scripted.run(req),
      }),
    });
    const base = must(await h.runner.start(request({ target: target.base("main", "form") })));
    const finished = must(await h.runner.wait(base.id));
    h.clock.advance(1);
    const running = must(await h.runner.start(request({ command: HANGING })));
    const changeId = idOf("change", "c1");

    const { value } = await transact(h.db, h.clock, (unit: UnitOfWork<VerifyDb, DomainEvent>) =>
      verifyRunsInUnit(unit, changeId),
    );

    expect([finished.state, running.state]).toEqual(["finished", "running"]);
    expect(value.map((r) => r.id)).toEqual([finished.id, running.id]);
    expect(value).toEqual(await h.runner.list({ changeId }));
  });
});
