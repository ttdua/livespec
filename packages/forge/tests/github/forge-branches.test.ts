import { describe, expect, test } from "bun:test";
import { nth } from "../support/lookup.ts";
import type { ScriptedAnswer } from "../rest/test-support.ts";
import { next, REPO, setup, urlOf } from "./forge-test-kit.ts";

const pull = (base = "main") => ({
  status: 200,
  body: {
    number: 9,
    title: "T",
    body: "B",
    state: "open",
    merged_at: null,
    head: { ref: "feature", sha: "abc" },
    base: { ref: base },
    html_url: "https://github.com/acme/app/pull/9",
  },
});
const runs = (...names: readonly string[]) => ({
  status: 200,
  body: {
    total_count: names.length,
    check_runs: names.map((name) => ({
      name,
      status: "completed",
      conclusion: "success",
      html_url: null,
    })),
  },
});
const noStatuses = { status: 200, body: { state: "pending", statuses: [] } };
const branch = (...contexts: readonly string[]) => ({
  status: 200,
  body: { name: "main", protection: { required_status_checks: { contexts } } },
});
const unprotected = { status: 200, body: { name: "main", protected: false } };
const rules = (...contexts: readonly string[]) => ({
  status: 200,
  body: [
    { type: "deletion" },
    {
      type: "required_status_checks",
      parameters: { required_status_checks: contexts.map((context) => ({ context })) },
    },
  ],
});
const noRules = { status: 200, body: [] };

const checksOf = (names: readonly string[], ...reads: readonly ScriptedAnswer[]) => {
  const t = setup([pull(), runs(...names), noStatuses, ...reads]);
  return { ...t, result: t.forge.getChecks(REPO, 9) };
};

describe("GitHub required checks", () => {
  test("Branch protection marks its checks", async () => {
    const t = checksOf(["build", "lint"], branch("build", "e2e"), noRules);
    const r = await t.result;
    expect(r.ok && r.value).toEqual({
      state: "pending",
      checks: [
        { name: "build", state: "success", required: true },
        { name: "lint", state: "success" },
        { name: "e2e", state: "pending", required: true },
      ],
    });
    expect(urlOf(nth(t.requests, 3).url).pathname).toBe("/repos/acme/app/branches/main");
    expect(urlOf(nth(t.requests, 4).url).pathname).toBe("/repos/acme/app/rules/branches/main");
  });

  test("Ruleset adds a required check", async () => {
    const t = checksOf(["ci-ok"], unprotected, rules("ci-ok"));
    const r = await t.result;
    expect(r.ok && r.value).toEqual({
      state: "success",
      checks: [{ name: "ci-ok", state: "success", required: true }],
    });
  });

  test("Rules are not readable", async () => {
    const t = checksOf(["ci"], unprotected, { status: 403, body: { message: "Forbidden" } });
    const r = await t.result;
    expect(r.ok && r.value).toEqual({
      state: "success",
      checks: [{ name: "ci", state: "success" }],
    });
  });

  test("a branch that is not shown still reads the rules", async () => {
    for (const status of [403, 404]) {
      const t = checksOf(["ci"], { status, body: { message: "no" } }, rules("ci"));
      const r = await t.result;
      expect(r.ok && r.value.checks).toEqual([{ name: "ci", state: "success", required: true }]);
    }
  });

  test("Rate limit does not hide a required check", async () => {
    const reset = String(Date.parse("2026-10-21T07:15:00Z") / 1000);
    const limited = {
      status: 403,
      headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset },
      body: { message: "API rate limit exceeded" },
    };
    for (const reads of [[unprotected, limited], [limited]]) {
      const r = await checksOf(["ci"], ...reads).result;
      expect(!r.ok && r.error.code).toBe("rate-limited");
    }
  });

  test("Rules read fails", async () => {
    const r = await checksOf(["ci"], unprotected, { status: 502, body: { message: "bad" } }).result;
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("a required rule of an unknown shape fails the read", async () => {
    const odd = { status: 200, body: [{ type: "required_status_checks", parameters: {} }] };
    const r = await checksOf(["ci"], unprotected, odd).result;
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("rules are read from every page", async () => {
    const first = { ...rules("a"), headers: next(2) };
    const r = await checksOf([], unprotected, first, rules("b")).result;
    expect(r.ok && r.value.checks.map((c) => c.name)).toEqual(["a", "b"]);
  });

  test("the base branch name is one path segment", async () => {
    const t = setup([pull("release/1.x"), runs(), noStatuses, unprotected, noRules]);
    expect((await t.forge.getChecks(REPO, 9)).ok).toBe(true);
    expect(urlOf(nth(t.requests, 3).url).pathname).toBe("/repos/acme/app/branches/release%2F1.x");
    expect(urlOf(nth(t.requests, 4).url).pathname).toBe(
      "/repos/acme/app/rules/branches/release%2F1.x",
    );
  });
});

describe("GitHub branch deletion", () => {
  const remove = (answer: ScriptedAnswer, name = "livespec/per-ip-cap") => {
    const t = setup([answer]);
    return { ...t, result: t.forge.deleteBranch(REPO, name) };
  };

  test("Branch deleted", async () => {
    const t = remove({ status: 204 });
    expect((await t.result).ok).toBe(true);
    expect(nth(t.requests, 0).method).toBe("DELETE");
    expect(urlOf(nth(t.requests, 0).url).pathname).toBe(
      "/repos/acme/app/git/refs/heads/livespec/per-ip-cap",
    );
    expect(t.tracer.spans.map((s) => s.name)).toEqual(["forge.github.deleteBranch"]);
  });

  test("each segment of the branch is encoded", async () => {
    const t = remove({ status: 204 }, "a b/c#d");
    await t.result;
    expect(urlOf(nth(t.requests, 0).url).pathname).toBe(
      "/repos/acme/app/git/refs/heads/a%20b/c%23d",
    );
  });

  test("Branch already gone", async () => {
    for (const status of [404, 422]) {
      const r = await remove({ status, body: { message: "Reference does not exist" } }).result;
      expect(r.ok).toBe(true);
    }
  });

  test("Protected branch", async () => {
    const r = await remove({ status: 422, body: { message: "Cannot delete a protected branch" } })
      .result;
    expect(!r.ok && r.error.code).toBe("invalid");
  });

  test("another failure keeps its code", async () => {
    const r = await remove({ status: 403, body: { message: "Forbidden" } }).result;
    expect(!r.ok && r.error.code).toBe("unauthorized");
  });
});
