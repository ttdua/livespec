// Minimal stdio MCP server for the opt-in real-pi test: one tool, `echo`.
// Every `tools/call` appends one line to the file named by $STUB_LOG.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
import * as v from "valibot";

const log = process.env.STUB_LOG;

function send(message: unknown): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

const request = v.object({
  id: v.optional(v.union([v.number(), v.string()])),
  method: v.optional(v.string()),
  params: v.optional(
    v.looseObject({
      protocolVersion: v.optional(v.string()),
      arguments: v.optional(v.looseObject({ text: v.optional(v.string()) })),
    }),
  ),
});

function handle(msg: v.InferOutput<typeof request>): void {
  const { id, method, params } = msg;
  if (id === undefined) return; // notification (notifications/initialized)
  switch (method) {
    case undefined:
      send({ jsonrpc: "2.0", id, error: { code: -32600, message: "missing method" } });
      break;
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
      if (log !== undefined && log !== "")
        appendFileSync(log, `tools/call ${JSON.stringify(params)}\n`);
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
  if (line.trim() === "") return;
  try {
    handle(v.parse(request, JSON.parse(line)));
  } catch {
    // ignore malformed input
  }
});
