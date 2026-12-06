// Minimal stdio MCP server for the opt-in real-pi test: one tool, `echo`.
// Every `tools/call` appends one line to the file named by $STUB_LOG.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const log = process.env.STUB_LOG;

function send(message: unknown): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function handle(msg: { id?: number | string; method?: string; params?: any }): void {
  const { id, method, params } = msg;
  if (id === undefined) return; // notification (notifications/initialized)
  switch (method) {
    case "initialize":
      send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion ?? "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "stub", version: "0.0.0" },
        },
      });
      break;
    case "tools/list":
      send({
        jsonrpc: "2.0",
        id,
        result: {
          tools: [
            {
              name: "echo",
              description: "Echo the given text back.",
              inputSchema: {
                type: "object",
                properties: { text: { type: "string" } },
                required: ["text"],
              },
            },
          ],
        },
      });
      break;
    case "tools/call":
      if (log) appendFileSync(log, `tools/call ${JSON.stringify(params)}\n`);
      send({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: String(params?.arguments?.text ?? "") }] },
      });
      break;
    default:
      send({ jsonrpc: "2.0", id, error: { code: -32601, message: `unknown method ${method}` } });
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  try {
    handle(JSON.parse(line));
  } catch {
    // ignore malformed input
  }
});
