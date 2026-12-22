import { fetchStub } from "../support/fetch-stub.ts";
import { nth } from "../support/lookup.ts";
import { afterEach, describe, expect, test } from "bun:test";
import type { ForgeErrorCode } from "../../src/ports.ts";
import { createGithubScopes } from "../../src/adapters/github-scopes.ts";

const TOKEN = "ghp_supersecret";
let servers: ReturnType<typeof Bun.serve>[] = [];
afterEach(async () => {
  await Promise.all(servers.map((s) => s.stop(true)));
  servers = [];
});

function serve(handler: (req: Request) => Response) {
  const requests: { path: string; authorization: string | null }[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      requests.push({
        path: new URL(req.url).pathname,
        authorization: req.headers.get("authorization"),
      });
      return handler(req);
    },
  });
  servers.push(server);
  const base = `http://127.0.0.1:${server.port}`;
  return { requests, scopes: createGithubScopes({ apiBase: () => base }) };
}

describe("github scopes", () => {
  test("All scopes granted", async () => {
    const { scopes, requests } = serve(
      () => new Response("{}", { headers: { "X-OAuth-Scopes": "repo, read:org, gist" } }),
    );
    const r = await scopes.read("github.com", TOKEN);
    expect(r).toEqual({ ok: true, value: ["repo", "read:org", "gist"] });
    expect(requests[0]?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(requests[0]?.path).toBe("/user");
  });

  test("header absent gives undefined", async () => {
    const { scopes } = serve(() => new Response("{}"));
    expect(await scopes.read("github.com", TOKEN)).toEqual({ ok: true, value: undefined });
  });

  test("GitHub failed answers", async () => {
    const cases: [Response, ForgeErrorCode][] = [
      [new Response("", { status: 401 }), "unauthorized"],
      [new Response("", { status: 429 }), "rate-limited"],
      [
        new Response("", { status: 403, headers: { "X-RateLimit-Remaining": "0" } }),
        "rate-limited",
      ],
      [new Response("", { status: 502 }), "unavailable"],
      [new Response("", { status: 404 }), "invalid"],
    ];
    for (const [response, code] of cases) {
      const { scopes } = serve(() => response.clone());
      const r = await scopes.read("github.com", TOKEN);
      expect(!r.ok && r.error.code).toBe(code);
      expect(JSON.stringify(r)).not.toContain(TOKEN);
    }
  });

  test("closed port is unavailable", async () => {
    const refused = fetchStub(async () => {
      throw new TypeError("Unable to connect. Is the computer able to access the url?");
    });
    const r = await createGithubScopes({ fetch: refused }).read("github.com", TOKEN);
    expect(!r.ok && r.error.code).toBe("unavailable");
    expect(JSON.stringify(r)).not.toContain(TOKEN);
  });

  test("Enterprise host API", async () => {
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    const fake = fetchStub(async (input, init) => {
      seen.push({ url: input instanceof Request ? input.url : String(input), init });
      return new Response("{}");
    });
    const scopes = createGithubScopes({ fetch: fake });
    await scopes.read("ghe.example", TOKEN);
    await scopes.read("github.com", TOKEN);
    expect(seen.map((s) => s.url)).toEqual([
      "https://ghe.example/api/v3/user",
      "https://api.github.com/user",
    ]);
    expect(seen.every((s) => s.init?.redirect === "error")).toBe(true);
  });

  test("a redirect is not followed", async () => {
    const target = serve(() => new Response("{}"));
    const targetUrl = `http://127.0.0.1:${nth(servers, 0).port}/stolen`;
    const { scopes } = serve(
      () => new Response("", { status: 302, headers: { Location: targetUrl } }),
    );
    const r = await scopes.read("github.com", TOKEN);
    expect(!r.ok && r.error.code).toBe("unavailable");
    expect(target.requests.length).toBe(0);
  });
});
