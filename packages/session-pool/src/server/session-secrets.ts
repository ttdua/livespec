import type { CreateSessionRequest } from "@livespec/contracts";

const BEARER = "Bearer ";

/**
 * The secrets a session was launched with: the environment and header values of its MCP servers,
 * the session token among them. A `Bearer` value counts with and without its prefix.
 */
export function sessionSecrets(request: CreateSessionRequest): readonly string[] {
  return request.mcpServers
    .flatMap((s) => Object.values(s.transport === "stdio" ? s.env : (s.headers ?? {})))
    .flatMap((v) => (v.startsWith(BEARER) ? [v, v.slice(BEARER.length)] : [v]));
}
