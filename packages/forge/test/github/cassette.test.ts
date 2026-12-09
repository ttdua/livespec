import { describe, expect, test } from "bun:test";
import { recordingFetch, replayFetch, type Cassette, type Exchange } from "./cassette.ts";
import { createSandbox, fixtureMode } from "./sandbox.ts";

const meta = {
  repo: "acme/app",
  host: "github.com",
  user: "me",
  runId: "r1",
  baseBranch: "main",
} as const;
const auth = { headers: { Authorization: "Bearer t" } };
const url = (p: string) => `https://api.github.com${p}`;
const ex = (
  method: string,
  path: string,
  body: unknown,
  resBody: unknown,
  status = 200,
): Exchange => ({
  request: { method, path, ...(body === undefined ? {} : { body }) },
  response: { status, headers: {}, body: resBody },
});
const cassette = (exchanges: Exchange[]): Cassette => ({ version: 1, meta, exchanges });

describe("replayFetch", () => {
  test("serves the same key in recorded order, then throws", async () => {
    const f = replayFetch(
      cassette([
        ex("GET", "/a?x=1", undefined, { n: 1 }),
        ex("GET", "/a?x=1", undefined, { n: 2 }),
      ]),
    );
    const get = async () => (await f(url("/a?x=1"), auth)).json();
    expect(await get()).toEqual({ n: 1 });
    expect(await get()).toEqual({ n: 2 });
    await expect(get()).rejects.toThrow("GET /a?x=1");
  });

  test("ignores JSON key order in the body", async () => {
    const f = replayFetch(
      cassette([ex("POST", "/p", { a: 1, b: { c: 2, d: 3 } }, { ok: true }, 201)]),
    );
    const res = await f(url("/p"), { ...auth, method: "POST", body: '{"b":{"d":3,"c":2},"a":1}' });
    expect(res.status).toBe(201);
  });

  test("an unmatched request names method and path", async () => {
    const f = replayFetch(cassette([]));
    await expect(
      f(url("/repos/acme/app/issues"), { ...auth, method: "POST", body: "{}" }),
    ).rejects.toThrow("POST /repos/acme/app/issues");
  });

  test("reads method, headers and body from a Request input", async () => {
    const f = replayFetch(cassette([ex("POST", "/p", { a: 1 }, { ok: true }, 201)]));
    const req = new Request(url("/p"), {
      method: "POST",
      headers: { Authorization: "Bearer t" },
      body: '{"a":1}',
    });
    expect((await f(req)).status).toBe(201);
  });

  test("a request without Authorization throws", async () => {
    const f = replayFetch(cassette([ex("GET", "/a", undefined, {})]));
    await expect(f(url("/a"))).rejects.toThrow("Authorization");
  });
});

describe("recordingFetch", () => {
  const record = async (path: string, answer: Response, init: RequestInit = {}) => {
    const rec = recordingFetch(
      async () => answer,
      meta,
      () => ["sekret"],
    );
    await rec.fetch(url(path), { ...auth, ...init });
    return rec.cassette();
  };

  test("keeps only the sandbox repo in /user/repos and redacts emails", async () => {
    const body = [
      { full_name: "acme/app", owner: { email: "a@b.c" } },
      { full_name: "other/secret" },
    ];
    const c = await record("/user/repos?per_page=100", Response.json(body));
    expect(c.exchanges[0]?.response.body).toEqual([
      { full_name: "acme/app", owner: { email: "redacted@example.invalid" } },
    ]);
  });

  test("stores no request headers, five response headers, and scrubs tokens", async () => {
    const res = new Response('{"m":"sekret"}', {
      headers: { "content-type": "application/json", link: "<x>", "set-cookie": "s=1", etag: "e" },
    });
    const c = await record("/a", res);
    const e = c.exchanges[0];
    expect(Object.keys(e?.response.headers ?? {}).sort()).toEqual(["content-type", "link"]);
    expect(e?.response.body).toEqual({ m: "***" });
    expect(JSON.stringify(c)).not.toContain("Bearer");
  });
});

describe("recordingFetch settleWritesMs", () => {
  test("waits after a POST answer but not after a GET", async () => {
    const waits: number[] = [];
    const rec = recordingFetch(
      async () => Response.json({}),
      meta,
      () => [],
      { settleWritesMs: 3000, sleep: async (ms) => void waits.push(ms) },
    );
    await rec.fetch(url("/a"), auth);
    expect(waits).toEqual([]);
    await rec.fetch(url("/a"), { ...auth, method: "POST", body: "{}" });
    expect(waits).toEqual([3000]);
  });
});

describe("fixtureMode", () => {
  test("replays by default", () => {
    expect(fixtureMode({})).toEqual({ kind: "replay" });
  });
  test("records with all three variables", () => {
    expect(
      fixtureMode({
        LIVESPEC_GITHUB_RECORD: "1",
        LIVESPEC_GITHUB_SANDBOX: "acme/app",
        LIVESPEC_GITHUB_USER: "me",
      }),
    ).toEqual({ kind: "record", host: "github.com", owner: "acme", name: "app", user: "me" });
  });
  test("throws when RECORD=1 lacks the others", () => {
    expect(() => fixtureMode({ LIVESPEC_GITHUB_RECORD: "1" })).toThrow("LIVESPEC_GITHUB_SANDBOX");
  });
});

describe("createSandbox", () => {
  test("creates ref and commit per call", async () => {
    const calls: string[] = [];
    const http = {
      request: async (r: { method: string; path: string; body?: unknown }) => {
        calls.push(`${r.method} ${r.path} ${JSON.stringify(r.body ?? null)}`);
        return {
          ok: true,
          value: { status: 200, headers: new Headers(), body: { object: { sha: "S" } } },
        };
      },
      all: async () => ({ ok: true, value: [] }),
    };
    const sb = createSandbox({
      http: http as never,
      repo: { owner: "acme", name: "app" },
      baseBranch: "main",
      runId: "r1",
    });
    expect(await sb.nextHeadBranch()).toBe("livespec-fixture/r1-1");
    expect(calls[0]).toBe("GET /repos/acme/app/git/ref/heads/main null");
    expect(calls[1]).toContain(
      'POST /repos/acme/app/git/refs {"ref":"refs/heads/livespec-fixture/r1-1","sha":"S"}',
    );
    expect(calls[2]).toContain("PUT /repos/acme/app/contents/fixtures/r1-1.txt");
    expect(calls[2]).toContain('"content":"MQ=="');
  });
});
