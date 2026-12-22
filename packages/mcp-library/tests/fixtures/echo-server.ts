import { writeFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

if (process.env.FIXTURE_TOKEN !== "t") {
  process.stderr.write("fixture: bad token\n");
  process.exit(1);
}
const pidFile = process.env.FIXTURE_PID_FILE;
if (pidFile !== undefined && pidFile !== "") writeFileSync(pidFile, String(process.pid));
const envFile = process.env.FIXTURE_ENV_FILE;
if (envFile !== undefined && envFile !== "") writeFileSync(envFile, JSON.stringify(process.env));

const server = new McpServer({ name: "echo", version: "1.0.0" });
server.registerTool("echo", { description: "Echo text" }, () => ({
  content: [{ type: "text", text: "echo" }],
}));
await server.connect(new StdioServerTransport());
