import type { Connection } from "@livespec/forge";

/** The HTTPS clone URL of `repo` on the connection's forge; it never carries credentials. */
export function cloneUrl(c: Connection, repo: { owner: string; name: string }): string {
  const base = c.forge === "github" ? `https://${c.host}` : (c.baseUrl ?? `https://${c.host}`);
  return `${base}/${repo.owner}/${repo.name}.git`;
}
