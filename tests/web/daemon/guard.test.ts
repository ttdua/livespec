import { describe, expect, test } from "bun:test";
import { guard, HEALTH_PATH, MCP_PATH } from "../../../apps/web/src/lib/server/daemon/guard";

const T = "T";
function setup() {
  let calls = 0;
  const handler = guard({
    port: () => 4317,
    token: T,
    handler: () => {
      calls++;
      return new Response("app");
    },
  });
  const send = (path: string, headers: Record<string, string> = {}, method = "GET") =>
    handler(
      new Request(`http://127.0.0.1:4317${path}`, {
        method,
        headers: { host: "127.0.0.1:4317", ...headers },
      }),
      undefined as never,
    ) as Promise<Response> | Response;
  return { send, calls: () => calls };
}
const COOKIE = { cookie: "livespec_token_4317=T" };

describe("guard", () => {
  test("no credentials → 401 with hint", async () => {
    const { send, calls } = setup();
    for (const p of ["/", "/_app/immutable/x.js"]) {
      const r = await send(p);
      expect(r.status).toBe(401);
      expect(await r.text()).toContain("run livespec again");
    }
    expect(calls()).toBe(0);
  });
  test("query token → 303 + cookie, query stripped", async () => {
    const { send, calls } = setup();
    const r = await send("/changes?x=1&t=T");
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/changes?x=1");
    const c = r.headers.get("set-cookie") ?? "";
    for (const s of ["livespec_token_4317=T", "HttpOnly", "SameSite=Strict", "Path=/"])
      expect(c).toContain(s);
    expect((await send("/?t=T")).headers.get("location")).toBe("/");
    expect((await send("/?t=T", {}, "HEAD")).status).toBe(303);
    expect((await send("//evil.com/?t=T")).headers.get("location")).toBe("/evil.com/");
    expect(calls()).toBe(0);
  });
  test("cookie", async () => {
    const { send, calls } = setup();
    expect((await send("/", COOKIE)).status).toBe(200);
    expect(calls()).toBe(1);
    expect((await send("/", { cookie: "livespec_token_9999=T" })).status).toBe(401);
    expect((await send("/", { cookie: "livespec_token_4317=WRONG" })).status).toBe(401);
    const r = await send("/?t=WRONG", COOKIE);
    expect(r.status).toBe(200);
    expect(r.headers.get("set-cookie")).toBeNull();
  });
  test("bad query tokens", async () => {
    const { send } = setup();
    expect((await send("/?t=T", {}, "POST")).headers.get("set-cookie")).toBeNull();
    expect((await send("/?t=T", {}, "POST")).status).toBe(401);
    for (const p of [
      "/?t=WRONG",
      "/?t=",
      "/?t=T&t=T",
      `/?t=${encodeURIComponent("é".repeat(43))}`,
    ]) {
      const r = await send(p);
      expect(r.status).toBe(401);
      expect(r.headers.get("set-cookie")).toBeNull();
    }
  });
  test("health", async () => {
    const { send } = setup();
    expect(HEALTH_PATH).toBe("/_livespec/health");
    const r = await send(HEALTH_PATH);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("ok");
    expect((await send(HEALTH_PATH, { host: "evil.example:4317" })).status).toBe(403);
  });
  test("origin", async () => {
    const { send } = setup();
    expect((await send("/", { ...COOKIE, origin: "https://evil.example" })).status).toBe(403);
    expect((await send("/", { ...COOKIE, origin: "null" })).status).toBe(403);
    expect((await send("/", { ...COOKIE, origin: "http://127.0.0.1:4317" })).status).toBe(200);
    expect((await send("/", COOKIE)).status).toBe(200);
  });
  test("host", async () => {
    const { send } = setup();
    for (const host of [
      "evil.example:4317",
      "localhost:4317",
      "127.0.0.1.:4317",
      "127.0.0.1:9999",
    ]) {
      expect((await send("/", { ...COOKIE, host })).status).toBe(403);
    }
  });

  test("MCP endpoint does not need the browser token", async () => {
    const { send, calls } = setup();
    expect(MCP_PATH).toBe("/mcp");
    const r = await send("/mcp", {}, "POST");
    expect(r.status).toBe(200);
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(calls()).toBe(1);
  });
  test("MCP endpoint keeps the Host and Origin checks", async () => {
    const { send, calls } = setup();
    expect((await send("/mcp", { origin: "https://evil.example" }, "POST")).status).toBe(403);
    expect((await send("/mcp", { host: "evil.example" }, "POST")).status).toBe(403);
    expect(calls()).toBe(0);
  });
  test("only the exact MCP path bypasses the cookie", async () => {
    const { send, calls } = setup();
    expect((await send("/mcp/x", {}, "POST")).status).toBe(401);
    expect(calls()).toBe(0);
  });
});
