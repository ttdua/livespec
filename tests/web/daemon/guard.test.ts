import { describe, expect, test } from "bun:test";
import { stubServer } from "../support/helpers.ts";
import { guard, HEALTH_PATH, MCP_PATH } from "../../../apps/web/src/lib/server/daemon/guard";

function setup() {
  let calls = 0;
  const handler = guard({
    port: () => 4317,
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
      stubServer(),
    );
  return { send, calls: () => calls };
}

describe("guard", () => {
  test("serves without any token or cookie", async () => {
    const { send, calls } = setup();
    for (const p of ["/", "/_app/immutable/x.js"]) {
      const r = await send(p);
      expect(r.status).toBe(200);
      expect(r.headers.get("set-cookie")).toBeNull();
    }
    expect(calls()).toBe(2);
  });

  test("old tokened link is served", async () => {
    const { send } = setup();
    const r = await send("/?t=abc");
    expect(r.status).toBe(200);
    expect(r.headers.get("set-cookie")).toBeNull();
  });

  test("origin", async () => {
    const { send } = setup();
    expect((await send("/", { origin: "https://evil.example" })).status).toBe(403);
    expect((await send("/", { origin: "null" })).status).toBe(403);
    expect((await send("/", { origin: "http://127.0.0.1:4317" })).status).toBe(200);
    expect((await send("/", { origin: "http://localhost:4317" })).status).toBe(200);
    expect((await send("/")).status).toBe(200);
    expect((await send("/", { origin: "http://localhost:9999" })).status).toBe(403);
  });

  test("host", async () => {
    const { send, calls } = setup();
    for (const host of [
      "evil.example:4317",
      "localhost:9999",
      "127.0.0.1.:4317",
      "localhost.:4317",
      "127.0.0.1:9999",
      "LOCALHOST:4317",
    ]) {
      expect((await send("/", { host }, "POST")).status).toBe(403);
    }
    expect(calls()).toBe(0);
    expect((await send("/x", { host: "localhost:4317" }, "POST")).status).toBe(200);
  });

  test("localhost page load is redirected", async () => {
    const { send, calls } = setup();
    const r = await send("/changes?x=1", { host: "localhost:4317" });
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe("http://127.0.0.1:4317/changes?x=1");
    const head = await send("/x", { host: "localhost:4317" }, "HEAD");
    expect(head.status).toBe(307);
    expect(head.headers.get("location")).toBe("http://127.0.0.1:4317/x");
    expect(calls()).toBe(0);
  });

  test("redirect keeps the loopback origin", async () => {
    const { send } = setup();
    const r = await send("//evil.com/x", { host: "localhost:4317" });
    expect(r.headers.get("location")).toBe("http://127.0.0.1:4317//evil.com/x");
  });

  test("health on both hosts", async () => {
    const { send } = setup();
    expect(HEALTH_PATH).toBe("/_livespec/health");
    for (const host of ["127.0.0.1:4317", "localhost:4317"]) {
      const r = await send(HEALTH_PATH, { host });
      expect(r.status).toBe(200);
      expect(await r.text()).toBe("ok");
    }
    expect((await send(HEALTH_PATH, { host: "evil.example:4317" })).status).toBe(403);
  });

  test("MCP on localhost is not redirected", async () => {
    const { send, calls } = setup();
    expect(MCP_PATH).toBe("/mcp");
    expect((await send("/mcp", { host: "localhost:4317" })).status).toBe(200);
    expect((await send("/mcp", { host: "localhost:4317" }, "POST")).status).toBe(200);
    expect(calls()).toBe(2);
    expect((await send("/mcp/x", { host: "localhost:4317" })).status).toBe(307);
  });

  test("localhost Origin passes the check", async () => {
    const { send, calls } = setup();
    const r = await send(
      "/mcp",
      { host: "localhost:4317", origin: "http://localhost:4317" },
      "POST",
    );
    expect(r.status).toBe(200);
    expect(calls()).toBe(1);
  });

  test("MCP keeps the Host and Origin checks", async () => {
    const { send, calls } = setup();
    expect((await send("/mcp", { origin: "https://evil.example" }, "POST")).status).toBe(403);
    expect((await send("/mcp", { host: "evil.example" }, "POST")).status).toBe(403);
    expect(calls()).toBe(0);
  });

  describe("remote and live requests", () => {
    const REMOTE = "/_app/remote/abc/getThing";
    const LIVE = "/_app/remote/abc/watchThing?payload=WyJwMSJd";
    const STREAM: Record<string, string> = { accept: "text/event-stream" };
    const cases: [string, string, string, Record<string, string>][] = [
      ["remote POST", REMOTE, "POST", {}],
      ["live GET", LIVE, "GET", STREAM],
    ];

    test.each(cases)(
      "%s is refused with a foreign Origin, Host or null Origin",
      async (_l, path, method, extra) => {
        const { send, calls } = setup();
        const refused: Record<string, string>[] = [
          { origin: "https://evil.example" },
          { origin: "http://127.0.0.1:9999" },
          { host: "evil.example:4317" },
          { host: "evil.example" },
          { origin: "null" },
        ];
        for (const headers of refused) {
          const r = await send(path, { ...extra, ...headers }, method);
          expect(r.status, JSON.stringify(headers)).toBe(403);
          expect(r.headers.get("set-cookie")).toBeNull();
        }
        expect(calls()).toBe(0);
      },
    );

    test.each(cases)(
      "%s on 127.0.0.1 is accepted without a cookie",
      async (_l, path, method, extra) => {
        const { send, calls } = setup();
        const bare = await send(path, extra, method);
        const sameOrigin = await send(path, { ...extra, origin: "http://127.0.0.1:4317" }, method);
        for (const r of [bare, sameOrigin]) {
          expect(r.status).toBe(200);
          expect(r.headers.get("set-cookie")).toBeNull();
        }
        expect(calls()).toBe(2);
      },
    );

    test("live GET on localhost is redirected to 127.0.0.1", async () => {
      const { send, calls } = setup();
      const r = await send(LIVE, { ...STREAM, host: "localhost:4317" });
      expect(r.status).toBe(307);
      expect(r.headers.get("location")).toBe(`http://127.0.0.1:4317${LIVE}`);
      expect(r.headers.get("set-cookie")).toBeNull();
      expect(calls()).toBe(0);
    });
  });

  test("POST on localhost passes through", async () => {
    const { send } = setup();
    expect((await send("/x", { host: "localhost:4317" }, "POST")).status).toBe(200);
  });
});
