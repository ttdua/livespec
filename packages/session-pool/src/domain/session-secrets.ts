import type { McpServerSpec } from "@livespec/contracts";

const AFTER_SCHEME = /^\s*\S+\s+(\S[\s\S]*?)\s*$/;

function headerSecrets(value: string): readonly string[] {
  const [, credential] = AFTER_SCHEME.exec(value) ?? [];
  return credential === undefined ? [value] : [value, credential];
}

/**
 * Every environment and header value of the servers; a header value of more than one word is also
 * listed without its first one. Empty values are left out.
 */
export function sessionSecrets(servers: readonly McpServerSpec[]): readonly string[] {
  return servers
    .flatMap((server) =>
      server.transport === "stdio"
        ? Object.values(server.env)
        : Object.values(server.headers ?? {}).flatMap(headerSecrets),
    )
    .filter((value) => value !== "");
}
