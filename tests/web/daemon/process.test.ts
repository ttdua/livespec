import { describe, expect, test } from "bun:test";
import { defined } from "../support/helpers.ts";
import { isAlive, probe } from "../../../apps/web/src/lib/server/daemon/process.ts";

describe("isAlive", () => {
  test("true for the current process", () => expect(isAlive(process.pid)).toBe(true));
  test("false for a dead pid", () => expect(isAlive(2 ** 22 + 12345)).toBe(false));
});

describe("probe", () => {
  const serveBody = (body: string, status = 200) =>
    Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(body, { status }) });

  test("true for 200 ok", async () => {
    const s = serveBody("ok");
    expect(await probe(defined(s.port))).toBe(true);
    await s.stop(true);
  });
  test("false for another body or status", async () => {
    const a = serveBody("nope");
    const b = serveBody("ok", 500);
    expect(await probe(defined(a.port))).toBe(false);
    expect(await probe(defined(b.port))).toBe(false);
    await a.stop(true);
    await b.stop(true);
  });
  test("false when nothing listens", async () => {
    const s = serveBody("ok");
    const port = defined(s.port);
    await s.stop(true);
    expect(await probe(port)).toBe(false);
  });
});
