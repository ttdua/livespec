export type FetchHandler = (
  request: Request,
  server: Bun.Server<undefined>,
) => Response | Promise<Response>;

export const HEALTH_PATH = "/_livespec/health" as const;
/**
 * The exact path `/mcp` is exempt from the localhost page-load redirect (like the health route)
 * and authenticates with its own bearer session token; `/mcp/*` is not exempt.
 */
export const MCP_PATH = "/mcp" as const;

interface GuardOptions {
  port: () => number;
  handler: FetchHandler;
}

function plain(status: number, body: string, headers?: Record<string, string>): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", ...headers },
  });
}

function isLoopbackHost(host: string | null, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

function isLoopbackOrigin(origin: string | null, port: number): boolean {
  return (
    origin === null ||
    origin === `http://127.0.0.1:${port}` ||
    origin === `http://localhost:${port}`
  );
}

export function guard({ port, handler }: GuardOptions): FetchHandler {
  return (request, server) => {
    const current = port();
    const host = request.headers.get("host");
    if (!isLoopbackHost(host, current)) return plain(403, "Forbidden\n");
    if (!isLoopbackOrigin(request.headers.get("origin"), current)) {
      return plain(403, "Forbidden\n");
    }
    const url = new URL(request.url);
    if (url.pathname === HEALTH_PATH) return plain(200, "ok");
    if (url.pathname === MCP_PATH) return handler(request, server);
    const safeMethod = request.method === "GET" || request.method === "HEAD";
    if (safeMethod && host === `localhost:${current}`) {
      return new Response(null, {
        status: 307,
        headers: { location: `http://127.0.0.1:${current}${url.pathname}${url.search}` },
      });
    }
    return handler(request, server);
  };
}
