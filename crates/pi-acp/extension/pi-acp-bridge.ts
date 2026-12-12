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
    console.error("pi-acp-bridge: invalid PI_ACP_MCP_SERVERS:", error);
    return;
  }
  if (!Array.isArray(entries)) {
    console.error("pi-acp-bridge: PI_ACP_MCP_SERVERS is not a JSON array");
    return;
  }
  for (const entry of entries) {
    if (!isMcpServerEntry(entry)) {
      console.error("pi-acp-bridge: skipping malformed MCP server entry:", entry);
      continue;
    }
    try {
      pi.registerMcpServer(entry.name, entry.config);
    } catch (error) {
      console.error(`pi-acp-bridge: cannot register MCP server "${entry.name}":`, error);
    }
  }
}
