import { describe, expect, test } from "bun:test";
import {
  baseReportText,
  baseRunStarts,
  doneReport,
  openReport,
  waitingReport,
  type BaseReport,
} from "../../src/domain/base-report.ts";
import type { BaseRunFact } from "../../src/domain/facts.ts";
import { contractOf, planOf, unitOf, verifyRun } from "../testing/builders.ts";

const report = (state: BaseReport["state"], seq = 2): BaseReport => ({ seq, state });

describe("the report after the base runs", () => {
  test("a write or a retry opens the next report in starting", () => {
    expect(openReport(undefined)).toEqual(report("starting", 1));
    expect(openReport(report("done"))).toEqual(report("starting", 3));
  });

  test("only a starting report of the same seq begins to wait", () => {
    expect(waitingReport(report("starting"), 2)).toEqual(report("waiting"));
    expect(waitingReport(report("starting"), 1)).toBeUndefined();
    expect(waitingReport(report("waiting"), 2)).toBeUndefined();
    expect(waitingReport(report("done"), 2)).toBeUndefined();
  });

  test("only a waiting report of the same seq ends, so one side ends it", () => {
    expect(doneReport(report("waiting"), 2)).toEqual(report("done"));
    expect(doneReport(report("waiting"), 1)).toBeUndefined();
    expect(doneReport(report("starting"), 2)).toBeUndefined();
    expect(doneReport(report("done"), 2)).toBeUndefined();
    expect(doneReport(undefined, 2)).toBeUndefined();
  });
});

const fact = (unit: string, patch: Partial<BaseRunFact> = {}): BaseRunFact => ({
  unit,
  baseSha: "base1",
  command: `test ${unit}`,
  state: "finished",
  result: verifyRun("red"),
  ...patch,
});

const planned = (...units: string[]) =>
  units.map((name) => unitOf(name, { contract: contractOf({ verify: `test ${name}` }) }));

describe("base run states and their message", () => {
  test("only the run of the current base and command counts", () => {
    const runs = [
      fact("form"),
      fact("form", { command: "old", state: "running" }),
      fact("api", { baseSha: "old" }),
    ];
    expect(baseRunStarts(planned("form", "api"), planOf(), runs)).toEqual([
      { unit: "form", state: "finished", outcome: "red" },
      { unit: "api", state: "not-started" },
    ]);
  });

  test("a run that could not be started is not started, whatever an earlier run says", () => {
    expect(baseRunStarts(planned("form"), planOf(), [fact("form")], new Set(["form"]))).toEqual([
      { unit: "form", state: "not-started" },
    ]);
  });

  test("the message names every unit, its outcome and why it could not run", () => {
    const text = baseReportText(
      baseRunStarts(planned("form", "api", "db", "web"), planOf(), [
        fact("form"),
        fact("api", { result: verifyRun("cannot-run", { reason: "timeout" }) }),
        fact("db", { result: verifyRun("green", { outputTail: "secret output" }) }),
      ]),
    );
    expect(text).toBe(
      [
        "The base runs of the plan have ended.",
        "- form: red",
        "- api: could not run (timeout)",
        "- db: green, it already passes on the base",
        "- web: not started",
      ].join("\n"),
    );
  });
});
