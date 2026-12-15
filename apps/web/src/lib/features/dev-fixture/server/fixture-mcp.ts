import { domainError, err, ok } from "@livespec/contracts";
import { InMemorySecretSource, ScriptedProbe } from "@livespec/mcp-library/fakes";

export const MAX_FIXTURE_ROWS = 20;

const pad = (n: number): string => String(n).padStart(2, "0");

/** Name of the `n`th (1-based) bulk server of the `rows` scenario. */
export const rowServerName = (n: number): string => `row-server-${pad(n)}`;

/** Name of the `n`th bulk skill of the `rows` scenario. */
export const rowSkillName = (n: number): string => `row-skill-${pad(n)}`;

/** Name of the `n`th bulk runtime tool of the `rows` scenario. */
export const rowToolName = (n: number): string => `row_tool_${pad(n)}`;

export type FixtureMcp = { secrets: InMemorySecretSource; probe: ScriptedProbe };

/**
 * The dev server's MCP library adapters: `DOCS_TOKEN` comes from the environment, `DOCS_URL` from
 * the keychain, `WIKI_TOKEN` is missing; `docs` lists two tools, `wiki` cannot start.
 */
export function createFixtureMcp(): FixtureMcp {
  const secrets = new InMemorySecretSource({
    DOCS_TOKEN: "fixture-token",
    DOCS_URL: { value: "fixture-url", origin: "keychain" },
  });
  const probe = new ScriptedProbe();
  probe.script(
    "docs",
    ok([
      { name: "search", description: "Search the docs" },
      { name: "fetch", description: "Fetch a page" },
    ]),
  );
  probe.script("wiki", err(domainError("start-failed", "fixture wiki does not start")));
  for (let n = 1; n <= MAX_FIXTURE_ROWS; n++) {
    probe.script(rowServerName(n), ok([{ name: "lookup", description: "Look something up" }]));
  }
  return { secrets, probe };
}
