import * as v from "valibot";
import { nth } from "../support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { ManualClock } from "@livespec/contracts/fakes";
import type { Connection } from "../../src/domain/account.ts";
import { createKnownTokens } from "../../src/domain/known-tokens.ts";
import type { TokenSource } from "../../src/services/token-source.ts";
import { recordingLogger } from "../testing.ts";
import { domainError, err, ok } from "@livespec/contracts";
import { createGithubHttp, type GithubRequest } from "../../src/github/http.ts";
import { scriptedFetch, type ScriptedAnswer } from "../rest/test-support.ts";

const NOW = new Date("2026-10-21T07:00:00Z");
const nowSeconds = Math.floor(NOW.getTime() / 1000);
const conn = (host = "github.com"): Connection => ({
  ref: `github:${host}:me`,
  forge: "github",
  host,
  user: "me",
  connectedAt: NOW,
});
const GET: GithubRequest = { op: "getThing", method: "GET", path: "/repos/acme/app/issues" };

function setup(
  answers: readonly ScriptedAnswer[],
  o: { host?: string; timeoutMs?: number; tokens?: string[]; tokenFailure?: "unauthorized" } = {},
) {
  const script = scriptedFetch(answers);
  const knownTokens = createKnownTokens();
  knownTokens.add("t1");
  const calls = { token: 0, fresh: 0 };
  const fresh = [...(o.tokens ?? ["t2"])];
  const tokens: TokenSource = {
    async token() {
      calls.token++;
      return o.tokenFailure ? err(domainError(o.tokenFailure, "no token")) : ok("t1");
    },
    async fresh() {
      calls.fresh++;
      return ok(fresh.shift() ?? "t2");
    },
    clear() {},
  };
  const sleeps: number[] = [];
  const { logger, records } = recordingLogger();
  const http = createGithubHttp({
    connection: conn(o.host),
    tokens,
    knownTokens,
    clock: new ManualClock(NOW),
    logger,
    fetch: script.fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    ...(o.timeoutMs === undefined ? {} : { timeoutMs: o.timeoutMs }),
  });
  return { http, ...script, calls, sleeps, records };
}

const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

describe("request", () => {
  test("github.com URL, headers and redirect", async () => {
    const t = setup([{ status: 200, body: [] }]);
    await t.http.request({ ...GET, query: { per_page: "100" } }, v.unknown());
    const req = nth(t.requests, 0);
    expect(req.url).toBe("https://api.github.com/repos/acme/app/issues?per_page=100");
    expect(req.headers["authorization"]).toBe("Bearer t1");
    expect(req.headers["accept"]).toBe("application/vnd.github+json");
    expect(req.headers["x-github-api-version"]).toBe("2022-11-28");
    expect(req.redirect).toBe("error");
  });

  test("an enterprise host uses /api/v3", async () => {
    const t = setup([{ status: 200, body: {} }], { host: "ghe.example" });
    await t.http.request(GET, v.unknown());
    expect(nth(t.requests, 0).url).toBe("https://ghe.example/api/v3/repos/acme/app/issues");
  });

  test("a body is sent as JSON", async () => {
    const t = setup([{ status: 201, body: {} }]);
    await t.http.request({ ...GET, method: "POST", body: { title: "x" } }, v.unknown());
    expect(nth(t.requests, 0).body).toBe('{"title":"x"}');
  });

  test("204 with an empty body → ok, body undefined", async () => {
    const t = setup([{ status: 204 }]);
    const r = await t.http.request(GET, v.unknown());
    expect(r.ok && r.value.body).toBeUndefined();
    expect(r.ok && r.value.status).toBe(204);
  });

  test("an expected status is an answer", async () => {
    const t = setup([{ status: 404, body: { message: "Not Found" } }]);
    const r = await t.http.request(GET, v.unknown(), { statuses: [404], schema: v.unknown() });
    expect(r.ok && r.value.status).toBe(404);
  });

  test("a throwing fetch → unavailable", async () => {
    const t = setup([]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("unavailable");
  });

  test("a hanging fetch times out → unavailable", async () => {
    const t = setup(["hang"], { timeoutMs: 20 });
    expect(code(await t.http.request(GET, v.unknown()))).toBe("unavailable");
  });

  test("502 → unavailable", async () => {
    const t = setup([{ status: 502 }]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("unavailable");
  });

  test("a body that fails the schema → unavailable naming the op", async () => {
    const t = setup([{ status: 200, body: { n: "not a number" } }]);
    const r = await t.http.request(GET, v.object({ n: v.number() }));
    expect(code(r)).toBe("unavailable");
    expect(!r.ok && r.error.message).toContain(
      "GitHub getThing answered 200 with an unexpected body shape",
    );
  });

  test("a list page that fails the schema → unavailable", async () => {
    const t = setup([{ status: 200, body: [1, "x"] }]);
    expect(code(await t.http.all(GET, { atCap: "fail", schema: v.array(v.number()) }))).toBe(
      "unavailable",
    );
  });

  test("a non-JSON body on 200 → unavailable", async () => {
    const t = setup([{ status: 200, body: "<html>" }]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("unavailable");
  });

  test("a failure message is redacted", async () => {
    const t = setup([{ status: 422, body: { message: "bad token t1 here" } }]);
    const r = await t.http.request(GET, v.unknown());
    expect(!r.ok && r.error.message).toContain("***");
    expect(!r.ok && r.error.message).not.toContain("t1");
    expect(!r.ok && r.error.message).toContain("GitHub getThing answered 422");
  });
});

describe("token refresh", () => {
  test("401 then 200 → ok with the fresh token", async () => {
    const t = setup([{ status: 401 }, { status: 200, body: {} }]);
    expect((await t.http.request(GET, v.unknown())).ok).toBe(true);
    expect(t.calls.fresh).toBe(1);
    expect(nth(t.requests, 1).headers["authorization"]).toBe("Bearer t2");
  });

  test("401 twice → unauthorized after two requests", async () => {
    const t = setup([{ status: 401 }, { status: 401 }]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("unauthorized");
    expect(t.requests).toHaveLength(2);
  });

  test("a failed token read → its own code, no request", async () => {
    const t = setup([], { tokenFailure: "unauthorized" });
    expect(code(await t.http.request(GET, v.unknown()))).toBe("unauthorized");
    expect(t.requests).toHaveLength(0);
  });
});

describe("rate limits", () => {
  test("a reset in the past → sleep(0) then ok", async () => {
    const t = setup([
      {
        status: 403,
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(nowSeconds - 10) },
      },
      { status: 200, body: {} },
    ]);
    expect((await t.http.request(GET, v.unknown())).ok).toBe(true);
    expect(t.sleeps).toEqual([0]);
  });

  test("retry-after 3 → sleep(3000) then ok", async () => {
    const t = setup([
      { status: 429, headers: { "retry-after": "3" } },
      { status: 200, body: {} },
    ]);
    expect((await t.http.request(GET, v.unknown())).ok).toBe(true);
    expect(t.sleeps).toEqual([3000]);
  });

  test("a long wait → rate-limited at once, no sleep", async () => {
    const t = setup([
      {
        status: 403,
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(nowSeconds + 900) },
      },
    ]);
    const r = await t.http.request(GET, v.unknown());
    expect(code(r)).toBe("rate-limited");
    expect(!r.ok && r.error.message).toContain("retry after");
    expect(t.requests).toHaveLength(1);
    expect(t.sleeps).toEqual([]);
  });

  test("429 twice → rate-limited after two requests", async () => {
    const t = setup([
      { status: 429, headers: { "retry-after": "1" } },
      { status: 429, headers: { "retry-after": "1" } },
    ]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("rate-limited");
    expect(t.requests).toHaveLength(2);
  });

  test("401, 429, 200 → ok after three sends", async () => {
    const t = setup([
      { status: 401 },
      { status: 429, headers: { "retry-after": "1" } },
      { status: 200, body: {} },
    ]);
    expect((await t.http.request(GET, v.unknown())).ok).toBe(true);
    expect(t.requests).toHaveLength(3);
  });

  test("401, 429, 429 → rate-limited after three sends", async () => {
    const t = setup([
      { status: 401 },
      { status: 429, headers: { "retry-after": "1" } },
      { status: 429, headers: { "retry-after": "1" } },
    ]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("rate-limited");
    expect(t.requests).toHaveLength(3);
  });
});

const link = (page: number) => ({
  link: `<https://api.github.com/repos/acme/app/issues?page=${page}>; rel="next"`,
});

describe("all", () => {
  test("the first request carries per_page=100, and a caller can override it", async () => {
    const t = setup([
      { status: 200, body: [] },
      { status: 200, body: [] },
    ]);
    await t.http.all(GET, { atCap: "fail", schema: v.array(v.unknown()) });
    await t.http.all(
      { ...GET, query: { per_page: "50", state: "open" } },
      { atCap: "fail", schema: v.array(v.unknown()) },
    );
    expect(nth(t.requests, 0).url).toBe(
      "https://api.github.com/repos/acme/app/issues?per_page=100",
    );
    expect(nth(t.requests, 1).url).toBe(
      "https://api.github.com/repos/acme/app/issues?per_page=50&state=open",
    );
  });

  test("follows next links", async () => {
    const t = setup([
      { status: 200, headers: link(2), body: [1, 2] },
      { status: 200, body: [3] },
    ]);
    const r = await t.http.all(GET, { atCap: "fail", schema: v.array(v.number()) });
    expect(r.ok && r.value).toEqual([1, 2, 3]);
    expect(nth(t.requests, 1).url).toBe("https://api.github.com/repos/acme/app/issues?page=2");
  });

  test("a next link on another origin → unavailable after one request", async () => {
    const t = setup([
      {
        status: 200,
        headers: { link: '<https://evil.example/x?page=2>; rel="next"' },
        body: [1],
      },
    ]);
    expect(code(await t.http.all(GET, { atCap: "truncate", schema: v.array(v.unknown()) }))).toBe(
      "unavailable",
    );
    expect(t.requests).toHaveLength(1);
  });

  const eleven = (): ScriptedAnswer[] =>
    Array.from({ length: 11 }, (_, i) => ({ status: 200, headers: link(i + 2), body: [i] }));

  test("truncate at the cap → ten pages", async () => {
    const t = setup(eleven());
    const r = await t.http.all(GET, { atCap: "truncate", schema: v.array(v.number()) });
    expect(t.requests).toHaveLength(10);
    expect(r.ok && r.value).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test("fail at the cap → unavailable", async () => {
    const t = setup(eleven());
    expect(code(await t.http.all(GET, { atCap: "fail", schema: v.array(v.unknown()) }))).toBe(
      "unavailable",
    );
  });

  test("items picks the list from a wrapper object", async () => {
    const t = setup([
      { status: 200, headers: link(2), body: { total_count: 3, check_runs: ["a", "b"] } },
      { status: 200, body: { total_count: 3, check_runs: ["c"] } },
    ]);
    const r = await t.http.all<string>(GET, {
      atCap: "fail",
      schema: v.pipe(
        v.object({ check_runs: v.array(v.string()) }),
        v.transform((page) => page.check_runs),
      ),
    });
    expect(r.ok && r.value).toEqual(["a", "b", "c"]);
  });

  test("an unreadable body → unavailable", async () => {
    const t = setup([{ status: 200, body: { nope: true } }]);
    expect(code(await t.http.all(GET, { atCap: "fail", schema: v.array(v.unknown()) }))).toBe(
      "unavailable",
    );
  });
});

describe("logging", () => {
  test("no record carries the token; records carry op, method, status, attempt", async () => {
    const t = setup([{ status: 401, body: { message: "t1" } }, { status: 401 }]);
    await t.http.request(GET, v.unknown());
    expect(JSON.stringify(t.records)).not.toContain("t1");
    expect(nth(t.records, 0).fields).toMatchObject({
      op: "getThing",
      method: "GET",
      path: "/repos/acme/app/issues",
      status: 401,
      attempt: 1,
    });
    expect(Object.keys(nth(t.records, 0).fields).toSorted()).toEqual([
      "attempt",
      "method",
      "op",
      "path",
      "status",
    ]);
    expect(nth(t.records, 0).fields["path"]).toBe("/repos/acme/app/issues");
  });

  test("the path is logged without the query", async () => {
    const t = setup([{ status: 200, body: {} }]);
    await t.http.request({ ...GET, query: { q: "secret words" } }, v.unknown());
    expect(JSON.stringify(t.records)).not.toContain("secret");
  });

  test("a network error logs no status", async () => {
    const t = setup([]);
    await t.http.request(GET, v.unknown());
    expect(nth(t.records, 0).fields).toEqual({
      op: "getThing",
      method: "GET",
      path: "/repos/acme/app/issues",
      attempt: 1,
    });
  });
});
