import { join, resolve } from "node:path";

/** Command that runs the fake ACP agent with the given scenario file. */
export function fakeAgentCommand(scenarioPath: string): { command: string; args: string[] } {
  return {
    command: process.execPath,
    args: [join(import.meta.dir, "fake-acp-agent.ts"), resolve(scenarioPath)],
  };
}
