// Embedded by pi-acp. Registers the ACP-provided MCP servers with pi.
// Input: PI_ACP_MCP_SERVERS = JSON [{ name, config }]. No imports on purpose.
export default function (pi) {
  let entries = [];
  const raw = process.env.PI_ACP_MCP_SERVERS ?? "[]";
  // Keep MCP secrets out of the environment pi's tools (e.g. bash) inherit.
  delete process.env.PI_ACP_MCP_SERVERS;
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
    try {
      pi.registerMcpServer(entry.name, entry.config);
    } catch (error) {
      console.error(`pi-acp-bridge: cannot register MCP server "${entry?.name}":`, error);
    }
  }
}
