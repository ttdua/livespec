import { afterEach, describe, expect, test } from "bun:test";
import type { OrchestratorProvider } from "../../src/domain/orchestrator-providers.ts";
import { httpProviderModelCatalog } from "../../src/adapters/provider-catalog.ts";

type Custom = Extract<OrchestratorProvider, { kind: "custom" }>;
type Seen = { path: string; headers: Headers };

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterEach(() => {
  for (const s of servers.splice(0)) void s.stop(true);
});

function serve(handler: (req: Request) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      seen.push({ path: new URL(req.url).pathname, headers: req.headers });
      return handler(req);
    },
  });
  servers.push(server);
  return { seen, base: `http://127.0.0.1:${server.port}` };
}

function provider(baseUrl: string, patch: Partial<Custom> = {}): Custom {
  return {
    kind: "custom",
    id: "commandcode",
    name: "Command Code",
    wire: "anthropic-messages",
    baseUrl,
    headers: {},
    auth: "api-key",
    keyHeader: "authorization",
    models: [],
    ...patch,
  };
}

const LISTING = {
  data: [
    {
      id: "claude-opus-5-5",
      name: "Claude Opus",
      supported_endpoints: ["/messages"],
      context_length: 200000,
    },
    { id: "gpt-6-sol", supported_endpoints: ["/chat/completions", "/responses"] },
    { id: "local-1" },
    { name: "no id" },
  ],
};

describe("httpProviderModelCatalog", () => {
  test("Command Code models are filtered by wire", async () => {
    const { seen, base } = serve(() => Response.json(LISTING));
    const result = await httpProviderModelCatalog().list(provider(`${base}/v1`), "k");
    expect(seen[0]?.path).toBe("/v1/models");
    expect(seen[0]?.headers.get("authorization")).toBe("Bearer k");
    expect(seen[0]?.headers.get("anthropic-version")).toBe("2023-06-01");
    expect(result.ok && result.value).toEqual([
      { id: "claude-opus-5-5", name: "Claude Opus", contextWindow: 200000 },
      { id: "local-1", name: "local-1" },
    ]);
  });

  test("x-api-key placement", async () => {
    const { seen, base } = serve(() => Response.json(LISTING));
    await httpProviderModelCatalog().list(provider(`${base}/v1`, { keyHeader: "x-api-key" }), "k");
    expect(seen[0]?.headers.get("x-api-key")).toBe("k");
    expect(seen[0]?.headers.get("authorization")).toBeNull();
  });

  test("Keyless discovery sends no key", async () => {
    const { seen, base } = serve(() => Response.json(LISTING));
    await httpProviderModelCatalog().list(
      provider(base, { wire: "openai-completions", auth: "none" }),
      undefined,
    );
    expect(seen[0]?.headers.get("authorization")).toBeNull();
    expect(seen[0]?.headers.get("x-api-key")).toBeNull();
    expect(seen[0]?.headers.get("anthropic-version")).toBeNull();
  });

  test("Rejected key", async () => {
    const { base } = serve(() => new Response("secret-body-k", { status: 401 }));
    const result = await httpProviderModelCatalog().list(provider(base), "k");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("discovery-failed");
    expect(result.error.details).toEqual({ reason: "http-status", status: 401 });
    expect(JSON.stringify(result.error)).not.toContain("secret-body");
  });

  test("Endpoint that never answers", async () => {
    const { base } = serve(() => new Promise<Response>(() => {}));
    const result = await httpProviderModelCatalog({ timeoutMs: 50 }).list(provider(base), "k");
    expect(!result.ok && result.error.details).toEqual({ reason: "timeout" });
  });

  test("Unreachable endpoint", async () => {
    const closed = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") });
    const base = `http://127.0.0.1:${closed.port}`;
    await closed.stop(true);
    const result = await httpProviderModelCatalog().list(provider(base), "k");
    expect(!result.ok && result.error.details).toEqual({ reason: "network" });
  });

  test("Endpoint answering garbage", async () => {
    const { base } = serve(() => Response.json({ data: 5 }));
    const result = await httpProviderModelCatalog().list(provider(base), "k");
    expect(!result.ok && result.error.details).toEqual({ reason: "invalid-response" });
  });

  test("Body that is not JSON is invalid", async () => {
    const { base } = serve(() => new Response("<html>"));
    const result = await httpProviderModelCatalog().list(provider(base), "k");
    expect(!result.ok && result.error.details).toEqual({ reason: "invalid-response" });
  });

  test("Redirect is not followed", async () => {
    const other = serve(() => Response.json(LISTING));
    const { base } = serve(() => Response.redirect(`${other.base}/v1/models`, 302));
    const result = await httpProviderModelCatalog().list(provider(base), "k");
    expect(!result.ok && result.error.details).toEqual({ reason: "http-status", status: 302 });
    expect(other.seen).toHaveLength(0);
  });
});
