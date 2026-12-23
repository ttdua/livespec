import { fetchStub } from "../support/fetch-stub.ts";
import { afterEach, describe, expect, test } from "bun:test";
import { createGiteaProbe } from "../../src/adapters/gitea-probe.ts";

const TOKEN = "gta_secret";
const SCOPE_MSG = (s: string) =>
  `token does not have at least one of required scope(s), required=[${s}]`;

type Seen = { method: string; path: string; body: string; authorization: string | null };
type Answer = { status: number; message?: string };
const ROUTES = {
  user: "GET /api/v1/user",
  orgs: "GET /api/v1/user/orgs",
  repos: "POST /api/v1/user/repos",
  issues: "POST /api/v1/repos/livespec-scope-probe/livespec-scope-probe/issues",
} as const;

const routeNames = Object.keys(ROUTES).filter(isRouteName);
function isRouteName(k: string): k is keyof typeof ROUTES {
  return k in ROUTES;
}

let servers: ReturnType<typeof Bun.serve>[] = [];
afterEach(async () => {
  await Promise.all(servers.map((s) => s.stop(true)));
  servers = [];
});

function gitea(answers: Partial<Record<keyof typeof ROUTES, Answer>> = {}, prefix = "") {
  const seen: Seen[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      seen.push({
        method: req.method,
        path,
        body: await req.text(),
        authorization: req.headers.get("authorization"),
      });
      const key = `${req.method} ${path.slice(prefix.length)}`;
      const name = routeNames.find((k) => ROUTES[k] === key);
      const a = (name && answers[name]) ?? { status: 200 };
      return new Response(JSON.stringify({ message: a.message ?? "" }), { status: a.status });
    },
  });
  servers.push(server);
  return { seen, url: `http://127.0.0.1:${server.port}${prefix}` };
}

describe("gitea probe", () => {
  test("Probe routes", async () => {
    const { seen, url } = gitea();
    await createGiteaProbe().run(url, TOKEN);
    const keys = seen.map((s) => `${s.method} ${s.path}`).toSorted();
    expect(keys).toEqual(Object.values(ROUTES).toSorted());
    expect(seen.every((s) => s.authorization === `token ${TOKEN}`)).toBe(true);
    expect(seen.filter((s) => s.method === "POST").every((s) => s.body === "{}")).toBe(true);
  });

  test("All probes pass", async () => {
    const { url } = gitea({
      user: { status: 200 },
      orgs: { status: 200 },
      repos: { status: 422 },
      issues: { status: 404 },
    });
    expect(await createGiteaProbe().run(url, TOKEN)).toEqual({ ok: true, value: [] });
  });

  test("a missing scope is reported", async () => {
    const { url } = gitea({ issues: { status: 403, message: SCOPE_MSG("write:issue") } });
    expect(await createGiteaProbe().run(url, TOKEN)).toEqual({ ok: true, value: ["write:issue"] });
  });

  test("missing scopes keep GITEA_SCOPES order", async () => {
    const { url } = gitea({
      user: { status: 403, message: SCOPE_MSG("read:user") },
      repos: { status: 403, message: SCOPE_MSG("write:repository") },
    });
    const r = await createGiteaProbe().run(url, TOKEN);
    expect(r.ok && r.value).toEqual(["write:repository", "read:user"]);
  });

  test("Other 403 is not a missing scope", async () => {
    const { url } = gitea({ repos: { status: 403, message: "forbidden" } });
    expect(await createGiteaProbe().run(url, TOKEN)).toEqual({ ok: true, value: [] });
  });

  test("Revoked token", async () => {
    const { url } = gitea({ user: { status: 401 } });
    const r = await createGiteaProbe().run(url, TOKEN);
    expect(!r.ok && r.error.code).toBe("unauthorized");
    expect(JSON.stringify(r)).not.toContain(TOKEN);
  });

  test("error message does not embed userinfo", async () => {
    const failing = fetchStub(async () => {
      throw new Error("down");
    });
    const r = await createGiteaProbe({ fetch: failing }).run("https://u:p@git.example/", TOKEN);
    expect(!r.ok && r.error.message).toContain("git.example");
    expect(JSON.stringify(r)).not.toContain("u:p");
  });

  test("Server error", async () => {
    const { url } = gitea({ orgs: { status: 500 } });
    const r = await createGiteaProbe().run(url, TOKEN);
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("unauthorized wins over unavailable", async () => {
    const { url } = gitea({ orgs: { status: 500 }, repos: { status: 401 } });
    const r = await createGiteaProbe().run(url, TOKEN);
    expect(!r.ok && r.error.code).toBe("unauthorized");
  });

  test("base URL with path prefix is honoured", async () => {
    const { seen, url } = gitea({}, "/gitea");
    await createGiteaProbe().run(url, TOKEN);
    expect(seen.every((s) => s.path.startsWith("/gitea/api/v1/"))).toBe(true);
  });

  test("requests use redirect error", async () => {
    const inits: (RequestInit | undefined)[] = [];
    const fake = fetchStub(async (_u, init) => {
      inits.push(init);
      return new Response("{}");
    });
    await createGiteaProbe({ fetch: fake }).run("https://h", TOKEN);
    expect(inits).toHaveLength(4);
    expect(inits.every((i) => i?.redirect === "error")).toBe(true);
  });

  test("a 302 answer is unavailable and not followed", async () => {
    const target = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => new Response("{}"),
    });
    servers.push(target);
    let hits = 0;
    const counting = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => {
        hits++;
        return new Response("{}");
      },
    });
    servers.push(counting);
    const redirector = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () =>
        new Response("", {
          status: 302,
          headers: { Location: `http://127.0.0.1:${counting.port}/x` },
        }),
    });
    servers.push(redirector);
    const r = await createGiteaProbe().run(`http://127.0.0.1:${redirector.port}`, TOKEN);
    expect(!r.ok && r.error.code).toBe("unavailable");
    expect(hits).toBe(0);
  });
});
