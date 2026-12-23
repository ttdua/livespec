import * as v from "valibot";
import { nth } from "../support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import type { Connection } from "../../src/domain/account.ts";
import { createKnownTokens } from "../../src/domain/known-tokens.ts";
import { scriptedFetch, type ScriptedAnswer } from "../rest/test-support.ts";
import type { TokenSource } from "../../src/services/token-source.ts";
import { recordingLogger } from "../testing.ts";
import { createGiteaHttp, giteaApiBase, type GiteaRequest } from "../../src/gitea/http.ts";

const NOW = new Date("2026-10-21T07:00:00Z");
const nowSeconds = Math.floor(NOW.getTime() / 1000);
const BASE = "https://git.example:3000";
const conn: Connection = {
  ref: "gitea:git.example:3000:work",
  forge: "gitea",
  host: "git.example:3000",
  baseUrl: BASE,
  user: "dana",
  connectedAt: NOW,
};
const GET: GiteaRequest = { op: "getThing", method: "GET", path: "/repos/acme/app/issues" };

function setup(
  answers: readonly ScriptedAnswer[],
  o: { timeoutMs?: number; tokenFailure?: "not-found" } = {},
) {
  const script = scriptedFetch(answers);
  const knownTokens = createKnownTokens();
  knownTokens.add("t1");
  const calls = { token: 0, fresh: 0 };
  const tokens: TokenSource = {
    async token() {
      calls.token++;
      return o.tokenFailure ? err(domainError(o.tokenFailure, "no token")) : ok("t1");
    },
    async fresh() {
      calls.fresh++;
      return ok("t2");
    },
    clear() {},
  };
  const sleeps: number[] = [];
  const { logger, records } = recordingLogger();
  const http = createGiteaHttp({
    connection: conn,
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

const stubTokens: TokenSource = {
  token: async () => err(domainError("unavailable", "unused")),
  fresh: async () => err(domainError("unavailable", "unused")),
  clear: () => {},
};

const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

describe("giteaApiBase", () => {
  test("keeps a path prefix and exactly one slash", () => {
    expect(giteaApiBase("https://example.org/gitea/")).toBe("https://example.org/gitea/api/v1");
    expect(giteaApiBase("https://example.org")).toBe("https://example.org/api/v1");
  });
});

describe("createGiteaHttp", () => {
  test("throws without a base URL", () => {
    const { baseUrl: _, ...noBase } = conn;
    expect(() =>
      createGiteaHttp({
        connection: noBase,
        tokens: stubTokens,
        knownTokens: createKnownTokens(),
        clock: new ManualClock(NOW),
        logger: recordingLogger().logger,
      }),
    ).toThrow("Gitea connection gitea:git.example:3000:work has no base URL");
  });
});

describe("request", () => {
  test("URL, headers and redirect", async () => {
    const t = setup([{ status: 200, body: [] }]);
    await t.http.request(GET, v.unknown());
    const req = nth(t.requests, 0);
    expect(req.url).toBe(`${BASE}/api/v1/repos/acme/app/issues`);
    expect(req.headers["authorization"]).toBe("token t1");
    expect(req.headers["accept"]).toBe("application/json");
    expect(req.redirect).toBe("error");
  });

  test("a body is sent as JSON", async () => {
    const t = setup([{ status: 201, body: {} }]);
    await t.http.request({ ...GET, method: "POST", body: { a: 1 } }, v.unknown());
    expect(nth(t.requests, 0).headers["content-type"]).toBe("application/json");
    expect(nth(t.requests, 0).body).toBe('{"a":1}');
  });

  test("query parameters are sent", async () => {
    const t = setup([{ status: 200, body: [] }]);
    await t.http.request({ ...GET, query: { state: "open", q: "a b" } }, v.unknown());
    const url = new URL(nth(t.requests, 0).url);
    expect(url.searchParams.get("state")).toBe("open");
    expect(url.searchParams.get("q")).toBe("a b");
  });

  test("empty bodies are ok with an undefined body", async () => {
    for (const status of [204, 200]) {
      const t = setup([{ status }]);
      const r = await t.http.request(GET, v.unknown());
      expect(r.ok && r.value.body).toBeUndefined();
      expect(r.ok && r.value.status).toBe(status);
    }
  });

  test("a body that fails the schema → unavailable naming the op", async () => {
    const t = setup([{ status: 200, body: { n: "not a number" } }]);
    const r = await t.http.request(GET, v.object({ n: v.number() }));
    expect(code(r)).toBe("unavailable");
    expect(!r.ok && r.error.message).toContain(
      "Gitea getThing answered 200 with an unexpected body shape",
    );
  });

  test("a list page that fails the schema → unavailable", async () => {
    const t = setup([{ status: 200, body: [1, "x"] }]);
    expect(code(await t.http.all(GET, { atCap: "fail", schema: v.array(v.number()) }))).toBe(
      "unavailable",
    );
  });

  test("a non-JSON 200 is unavailable", async () => {
    const t = setup([{ status: 200, body: "<html>" }]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("unavailable");
  });

  test("an expected status is an answer", async () => {
    const t = setup([{ status: 404, body: { message: "gone" } }]);
    const r = await t.http.request(GET, v.unknown(), { statuses: [404], schema: v.unknown() });
    expect(r.ok && r.value.status).toBe(404);
  });

  test("status table", async () => {
    const cases: [number, string][] = [
      [502, "unavailable"],
      [403, "unauthorized"],
      [404, "not-found"],
      [409, "conflict"],
      [422, "invalid"],
    ];
    for (const [status, expected] of cases) {
      const t = setup([{ status, body: { message: "x" } }]);
      expect(code(await t.http.request(GET, v.unknown()))).toBe(expected);
    }
  });

  test("a throwing fetch is unavailable", async () => {
    const { http } = setup([]);
    expect(code(await http.request(GET, v.unknown()))).toBe("unavailable");
  });

  test("a hanging fetch times out", async () => {
    const t = setup(["hang"], { timeoutMs: 50 });
    expect(code(await t.http.request(GET, v.unknown()))).toBe("unavailable");
  });

  test("messages are redacted", async () => {
    const t = setup([{ status: 422, body: { message: "bad t1" } }]);
    const r = await t.http.request(GET, v.unknown());
    expect(!r.ok && r.error.message).toContain("***");
    expect(!r.ok && r.error.message).not.toContain("t1");
  });
});

describe("retries", () => {
  test("401 then 200 uses a fresh token", async () => {
    const t = setup([{ status: 401 }, { status: 200, body: {} }]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("ok");
    expect(t.calls.fresh).toBe(1);
    expect(nth(t.requests, 1).headers["authorization"]).toBe("token t2");
  });

  test("401, 401 is unauthorized after two sends", async () => {
    const t = setup([{ status: 401 }, { status: 401 }]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("unauthorized");
    expect(t.requests).toHaveLength(2);
  });

  test("a failing token source sends nothing", async () => {
    const t = setup([], { tokenFailure: "not-found" });
    expect(code(await t.http.request(GET, v.unknown()))).toBe("not-found");
    expect(t.requests).toHaveLength(0);
  });

  test("429 with retry-after waits and repeats", async () => {
    const t = setup([
      { status: 429, headers: { "retry-after": "3" } },
      { status: 200, body: {} },
    ]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("ok");
    expect(t.sleeps).toEqual([3000]);
  });

  test("429 without headers is rate-limited at once", async () => {
    const t = setup([{ status: 429 }]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("rate-limited");
    expect(t.requests).toHaveLength(1);
    expect(t.sleeps).toEqual([]);
  });

  test("403 with exhausted quota and past reset waits 0", async () => {
    const t = setup([
      {
        status: 403,
        headers: {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": String(nowSeconds - 5),
        },
      },
      { status: 200, body: {} },
    ]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("ok");
    expect(t.sleeps).toEqual([0]);
  });

  test("403 with retry-after waits and repeats", async () => {
    const t = setup([
      { status: 403, headers: { "retry-after": "2" } },
      { status: 200, body: {} },
    ]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("ok");
    expect(t.sleeps).toEqual([2000]);
  });

  test("a second 429 is rate-limited", async () => {
    const t = setup([
      { status: 429, headers: { "retry-after": "1" } },
      { status: 429, headers: { "retry-after": "1" } },
    ]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("rate-limited");
    expect(t.requests).toHaveLength(2);
  });

  test("401, 429, 200 takes three sends", async () => {
    const t = setup([
      { status: 401 },
      { status: 429, headers: { "retry-after": "1" } },
      { status: 200, body: {} },
    ]);
    expect(code(await t.http.request(GET, v.unknown()))).toBe("ok");
    expect(t.requests).toHaveLength(3);
  });
});

describe("logs", () => {
  test("records carry op, method, path, status and attempt, never the token or query", async () => {
    const t = setup([{ status: 401 }, { status: 401 }]);
    await t.http.request({ ...GET, query: { q: "secret" } }, v.unknown());
    const text = JSON.stringify(t.records);
    expect(text).not.toContain("t1");
    expect(text).not.toContain("secret");
    const fields = t.records.map((r) => r.fields);
    expect(fields).toEqual([
      { op: "getThing", method: "GET", path: "/repos/acme/app/issues", attempt: 1, status: 401 },
      { op: "getThing", method: "GET", path: "/repos/acme/app/issues", attempt: 2, status: 401 },
    ]);
  });
});

describe("all", () => {
  const next = { link: '<https://other.example/api/v1/x?page=2>; rel="next"' };

  test("builds pages on the base URL and ignores the link target", async () => {
    const t = setup([
      { status: 200, headers: next, body: [1, 2] },
      { status: 200, body: [3] },
    ]);
    const r = await t.http.all(
      { ...GET, path: "/x" },
      { atCap: "fail", schema: v.array(v.number()) },
    );
    expect(r.ok && r.value).toEqual([1, 2, 3]);
    const urls = t.requests.map((q) => new URL(q.url));
    expect(urls.map((u) => u.origin)).toEqual([BASE, BASE]);
    expect(urls.map((u) => u.pathname)).toEqual(["/api/v1/x", "/api/v1/x"]);
    expect(urls.map((u) => [u.searchParams.get("limit"), u.searchParams.get("page")])).toEqual([
      ["50", "1"],
      ["50", "2"],
    ]);
  });

  const eleven = (): ScriptedAnswer[] =>
    Array.from({ length: 11 }, (_, i) => ({ status: 200, headers: next, body: [i] }));

  test("truncate stops at ten pages", async () => {
    const t = setup(eleven());
    const r = await t.http.all(GET, { atCap: "truncate", schema: v.array(v.number()) });
    expect(t.requests).toHaveLength(10);
    expect(r.ok && r.value).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test("fail at the cap is unavailable", async () => {
    const t = setup(eleven());
    expect(code(await t.http.all(GET, { atCap: "fail", schema: v.array(v.unknown()) }))).toBe(
      "unavailable",
    );
  });

  test("items reads nested arrays", async () => {
    const t = setup([{ status: 200, body: { statuses: [1, 2] } }]);
    const r = await t.http.all<number>(GET, {
      atCap: "fail",
      schema: v.pipe(
        v.object({ statuses: v.array(v.number()) }),
        v.transform((page) => page.statuses),
      ),
    });
    expect(r.ok && r.value).toEqual([1, 2]);
  });

  test("a body without the list is unavailable", async () => {
    const t = setup([{ status: 200, body: {} }]);
    const r = await t.http.all(GET, {
      atCap: "fail",
      schema: v.pipe(
        v.object({ statuses: v.array(v.number()) }),
        v.transform((page) => page.statuses),
      ),
    });
    expect(code(r)).toBe("unavailable");
  });
});
