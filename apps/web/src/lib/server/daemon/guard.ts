import { tokenMatches } from "./token";

export type FetchHandler = (
  request: Request,
  server: Bun.Server<undefined>,
) => Response | Promise<Response>;

export const HEALTH_PATH = "/_livespec/health" as const;
/** The MCP endpoint authenticates with its own bearer token, not the browser cookie. */
export const MCP_PATH = "/mcp" as const;

interface GuardOptions {
  port: () => number;
  token: string;
  handler: FetchHandler;
}

const UNAUTHORIZED = "Unauthorized: run livespec again to open an authenticated URL.\n";

function plain(status: number, body: string, headers?: Record<string, string>): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", ...headers },
  });
}

function cookieName(port: number): string {
  return `livespec_token_${port}`;
}

function readCookie(header: string | null, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

function hostAllowed(request: Request, port: number): boolean {
  return request.headers.get("host") === `127.0.0.1:${port}`;
}

function originAllowed(request: Request, port: number): boolean {
  const origin = request.headers.get("origin");
  return origin === null || origin === `http://127.0.0.1:${port}`;
}

function hasValidCookie(request: Request, port: number, token: string): boolean {
  return tokenMatches(token, readCookie(request.headers.get("cookie"), cookieName(port)));
}

function queryToken(url: URL): string | undefined {
  const values = url.searchParams.getAll("t");
  return values.length === 1 ? values[0] : undefined;
}

function redirectWithCookie(url: URL, port: number, token: string): Response {
  url.searchParams.delete("t");
  const search = url.searchParams.toString();
  return new Response(null, {
    status: 303,
    headers: {
      location: url.pathname.replace(/^\/+/, "/") + (search ? `?${search}` : ""),
      "set-cookie": `${cookieName(port)}=${token}; HttpOnly; SameSite=Strict; Path=/`,
    },
  });
}

export function guard({ port, token, handler }: GuardOptions): FetchHandler {
  return (request, server) => {
    const current = port();
    if (!hostAllowed(request, current) || !originAllowed(request, current)) {
      return plain(403, "Forbidden\n");
    }
    const url = new URL(request.url);
    if (url.pathname === HEALTH_PATH) return plain(200, "ok");
    if (url.pathname === MCP_PATH) return handler(request, server);
    if (hasValidCookie(request, current, token)) return handler(request, server);
    const safeMethod = request.method === "GET" || request.method === "HEAD";
    if (safeMethod && tokenMatches(token, queryToken(url))) {
      return redirectWithCookie(url, current, token);
    }
    return plain(401, UNAUTHORIZED);
  };
}
