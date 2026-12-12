// Embedded by pi-acp. Registers the ACP-provided MCP servers with pi.
// Input: PI_ACP_MCP_SERVERS = JSON [{ name, config }]. No imports on purpose.

/** The slice of pi's extension API this bridge uses. */
interface PiExtensionApi {
  registerMcpServer(name: string, config: unknown): void;
}

interface McpServerEntry {
  name: string;
  config: unknown;
}

/** Writes one diagnostic line to stderr, which pi shows in its extension log. */
function report(message: string, detail?: unknown): void {
  const suffix = detail === undefined ? "" : ` ${describe(detail)}`;
  process.stderr.write(`pi-acp-bridge: ${message}${suffix}\n`);
}

function describe(detail: unknown): string {
  if (detail instanceof Error) return detail.message;
  try {
    // lib.d.ts types JSON.stringify as string, but it returns undefined for undefined/functions.
    const json: unknown = JSON.stringify(detail);
    return typeof json === "string" ? json : String(detail);
  } catch {
    return String(detail);
  }
}

function isMcpServerEntry(value: unknown): value is McpServerEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string" &&
    "config" in value
  );
}

export default function (pi: PiExtensionApi): void {
  const raw = process.env.PI_ACP_MCP_SERVERS ?? "[]";
  // Keep MCP secrets out of the environment pi's tools (e.g. bash) inherit.
  delete process.env.PI_ACP_MCP_SERVERS;
  let entries: unknown;
  try {
    entries = JSON.parse(raw);
  } catch (error) {
    report("invalid PI_ACP_MCP_SERVERS:", error);
    return;
  }
  if (!Array.isArray(entries)) {
    report("PI_ACP_MCP_SERVERS is not a JSON array");
    return;
  }
  for (const entry of entries) {
    if (!isMcpServerEntry(entry)) {
      report("skipping malformed MCP server entry:", entry);
      continue;
    }
    try {
      pi.registerMcpServer(entry.name, entry.config);
    } catch (error) {
      report(`cannot register MCP server "${entry.name}":`, error);
    }
  }
}
