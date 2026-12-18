import { expect, test } from "bun:test";
import { domainError, isRecord } from "@livespec/contracts";
import {
  errorFromDomain,
  invalidFromDomain,
} from "../../../apps/web/src/lib/server/remote/domain-error.ts";

// The root workspace cannot resolve @sveltejs/kit (an apps/web dependency), so thrown values are checked structurally.
function thrownBy(run: () => never): unknown {
  try {
    run();
  } catch (caught) {
    return caught;
  }
  throw new Error("expected a throw");
}

function issuesOf(caught: unknown): readonly { path?: unknown; message: unknown }[] {
  if (caught instanceof Error && caught.name === "ValidationError" && "issues" in caught) {
    const { issues } = caught;
    if (Array.isArray(issues))
      return issues.filter(isRecord).map((issue) => ({ ...issue, message: issue["message"] }));
  }
  throw new Error("not a validation error");
}

function statusOf(caught: unknown): unknown {
  return isRecord(caught) ? caught["status"] : undefined;
}

test("Issues keep their paths", () => {
  const caught = thrownBy(() =>
    invalidFromDomain(
      domainError("invalidPrice", "bad", {
        issues: [
          { path: "rates.input", message: "too low" },
          { path: "rates.output", message: "too high" },
        ],
      }),
    ),
  );
  const issues = issuesOf(caught);
  expect(issues.map((issue) => issue.path)).toEqual([
    ["rates", "input"],
    ["rates", "output"],
  ]);
  expect(issues.map((issue) => issue.message)).toEqual(["too low", "too high"]);
});

test("settings-conflict without issues becomes one form-level message", () => {
  const caught = thrownBy(() => invalidFromDomain(domainError("settings-conflict", "stale")));
  expect(issuesOf(caught)).toEqual([
    { message: "Settings changed since they were loaded. Reload and try again." },
  ]);
});

test("other codes without issues use the error message", () => {
  const caught = thrownBy(() => invalidFromDomain(domainError("boom", "plain")));
  expect(issuesOf(caught)).toEqual([{ message: "plain" }]);
});

test("errorFromDomain maps status by code, default 500", () => {
  const mapped = thrownBy(() =>
    errorFromDomain(domainError("invalid-query", "x"), { "invalid-query": 400 }),
  );
  expect(statusOf(mapped)).toBe(400);
  expect(statusOf(thrownBy(() => errorFromDomain(domainError("other", "x"), { a: 400 })))).toBe(
    500,
  );
});

test("model-not-in-pool shows a readable form message", () => {
  const caught = thrownBy(() =>
    invalidFromDomain(domainError("model-not-in-pool", "model x/y is not in the pool", {})),
  );
  expect(issuesOf(caught).map((i) => i.message)).toEqual([
    "This model is not in the orchestrator pool.",
  ]);
});
