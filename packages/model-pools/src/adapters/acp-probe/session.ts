import {
  client,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type ClientContext,
  type SessionConfigOption,
} from "@agentclientprotocol/sdk";
import type { ProbeReport } from "../../domain/values.ts";
import { ProbeFailure } from "./map-error.ts";
import type { AgentProcess } from "./process.ts";

type Select = Extract<SessionConfigOption, { type: "select" }>;

/** Runs initialize, session/new, one set_config_option per model, then session/close. */
export async function runProbeSession(proc: AgentProcess): Promise<ProbeReport> {
  const app = client().onRequest("*", ({ method }) => {
    throw RequestError.methodNotFound(method);
  });
  const connection = app.connect(ndJsonStream(proc.stdin, proc.stdout));
  try {
    return await discover(connection.agent, proc.cwd);
  } finally {
    connection.close();
  }
}

async function discover(agent: ClientContext, cwd: string): Promise<ProbeReport> {
  const init = await agent.request("initialize", {
    protocolVersion: PROTOCOL_VERSION,
    clientCapabilities: {},
  });
  const session = await agent.request("session/new", { cwd, mcpServers: [] });
  const modelOption = selectByCategory(session.configOptions, "model");
  if (modelOption === undefined) {
    throw new ProbeFailure("protocol-error", "agent advertises no model option");
  }
  const models: { id: string; thinkingLevels: readonly string[] }[] = [];
  for (const id of valuesOf(modelOption)) {
    const updated = await agent.request("session/set_config_option", {
      sessionId: session.sessionId,
      configId: modelOption.id,
      value: id,
    });
    const levels = selectByCategory(updated.configOptions, "thought_level");
    models.push({ id, thinkingLevels: levels === undefined ? [] : valuesOf(levels) });
  }
  if (init.agentCapabilities?.sessionCapabilities?.close !== undefined) {
    await agent.request("session/close", { sessionId: session.sessionId });
  }
  return { models };
}

function selectByCategory(
  options: readonly SessionConfigOption[] | null | undefined,
  category: string,
): Select | undefined {
  return options?.find((o): o is Select => o.type === "select" && o.category === category);
}

function valuesOf(option: Select): string[] {
  return option.options.flatMap((entry) =>
    "value" in entry ? [entry.value] : entry.options.map((o) => o.value),
  );
}
