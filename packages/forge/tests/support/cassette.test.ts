import { describe, expect, test } from "bun:test";
import {
  recordingFetch,
  replayFetch,
  scrubEmails,
  strayEmails,
  type Cassette,
  type Exchange,
} from "./cassette.ts";

const meta = {
  repo: "acme/app",
  host: "forge.test",
  user: "me",
  runId: "r1",
  baseBranch: "main",
} as const;
const auth = { headers: { Authorization: "Bearer t" } };
const url = (p: string) => `https://forge.test${p}`;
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
const identity = (e: Exchange): Exchange => e;

describe("replayFetch", () => {
  test("serves the same key in recorded order, then throws", async () => {
    const f = replayFetch(
      cassette([
        ex("GET", "/a?x=1", undefined, { n: 1 }),
        ex("GET", "/a?x=1", undefined, { n: 2 }),
      ]),
    );
    const get = async (): Promise<unknown> => (await f(url("/a?x=1"), auth)).json();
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
  test("stores no request headers, six response headers, and scrubs tokens", async () => {
    const res = new Response('{"m":"sekret"}', {
      headers: {
        "content-type": "application/json",
        link: "<x>",
        "x-total-count": "7",
        "set-cookie": "s=1",
        etag: "e",
      },
    });
    const rec = recordingFetch(async () => res, {
      meta,
      tokens: () => ["sekret"],
      hygiene: identity,
    });
    await rec.fetch(url("/a"), auth);
    const c = rec.cassette();
    const e = c.exchanges[0];
    expect(Object.keys(e?.response.headers ?? {}).toSorted()).toEqual([
      "content-type",
      "link",
      "x-total-count",
    ]);
    expect(e?.response.body).toEqual({ m: "***" });
    expect(JSON.stringify(c)).not.toContain("Bearer");
  });

  test("applies the hygiene function to each exchange", async () => {
    const rec = recordingFetch(async () => Response.json({ a: 1 }), {
      meta,
      tokens: () => [],
      hygiene: (e) => ({ ...e, response: { ...e.response, body: "cleaned" } }),
    });
    await rec.fetch(url("/a"), auth);
    expect(rec.cassette().exchanges[0]?.response.body).toBe("cleaned");
  });

  test("waits after a POST answer but not after a GET", async () => {
    const waits: number[] = [];
    const rec = recordingFetch(async () => Response.json({}), {
      meta,
      tokens: () => [],
      hygiene: identity,
      settleWritesMs: 3000,
      sleep: async (ms) => void waits.push(ms),
    });
    await rec.fetch(url("/a"), auth);
    expect(waits).toEqual([]);
    await rec.fetch(url("/a"), { ...auth, method: "POST", body: "{}" });
    expect(waits).toEqual([3000]);
  });
});

describe("scrubEmails", () => {
  test("redacts an address in the middle of a multi-line string", () => {
    expect(scrubEmails({ payload: "tree abc\nauthor A <a@corp.com> 1\n\nmsg" })).toEqual({
      payload: "tree abc\nauthor A <redacted@example.invalid> 1\n\nmsg",
    });
  });

  test("redacts every address of one string", () => {
    expect(scrubEmails("a@corp.com, b.c+d@sub.corp.io")).toBe(
      "redacted@example.invalid, redacted@example.invalid",
    );
  });

  test("keeps ssh URLs and noreply addresses", () => {
    const kept = [
      "git@github.com:acme/app.git",
      "git@localhost:acme/app.git",
      "1+me@users.noreply.github.com",
    ];
    expect(scrubEmails(kept)).toEqual(kept);
  });

  test("redacts inside nested arrays", () => {
    expect(scrubEmails({ a: [[{ b: ["x a@corp.com"] }]] })).toEqual({
      a: [[{ b: ["x redacted@example.invalid"] }]],
    });
  });
});

describe("strayEmails", () => {
  test("reads an address after an escaped line break of JSON text", () => {
    const json = JSON.stringify("a\nredacted@example.invalid\r\n\tgit@github.com:x\nb@corp.com");
    expect(strayEmails(json)).toEqual(["b@corp.com"]);
  });
});
