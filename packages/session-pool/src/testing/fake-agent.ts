import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./fake-acp-agent.ts", import.meta.url));

/** Command and arguments that run the fake ACP agent with a scenario file. */
export function fakeAcpAgentCommand(scenarioPath: string): { command: string; args: string[] } {
  const run = `(await import(${JSON.stringify(SCRIPT)})).runFakeAcpAgent(${JSON.stringify(scenarioPath)})`;
  return { command: process.execPath, args: ["-e", run] };
}

export type { FakeAcpScenario, FakeAcpTurn } from "./fake-acp-agent.ts";
