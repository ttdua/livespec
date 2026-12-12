import { createInterface } from "node:readline";
import { isRecord } from "@livespec/contracts";

// Hand-written newline-delimited JSON-RPC server. FIXTURE_MODE picks the tools/list reply.
const mode = process.env.FIXTURE_MODE;
const send = (m: unknown) => process.stdout.write(`${JSON.stringify(m)}\n`);

createInterface({ input: process.stdin }).on("line", (line) => {
  const parsed: unknown = JSON.parse(line);
  if (!isRecord(parsed) || typeof parsed.id !== "number") return;
  const msg = {
    id: parsed.id,
    method: parsed.method,
    params: isRecord(parsed.params) ? parsed.params : {},
  };
  if (msg.method === "initialize") {
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: msg.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "raw", version: "1.0.0" },
      },
    });
  } else if (msg.method === "tools/list") {
    if (mode === "malformed") send({ jsonrpc: "2.0", id: msg.id, result: { tools: "nope" } });
    else if (mode === "timeout-code") {
      send({ jsonrpc: "2.0", id: msg.id, error: { code: -32001, message: "request timed out" } });
    } else send({ jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: "boom" } });
  }
});
