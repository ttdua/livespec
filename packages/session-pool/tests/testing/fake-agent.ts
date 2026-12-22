import { symlink } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./fake-acp-agent.ts", import.meta.url));

/** Command and arguments that run the fake ACP agent with a scenario file. */
export function fakeAcpAgentCommand(scenarioPath: string): { command: string; args: string[] } {
  const run = `(await import(${JSON.stringify(SCRIPT)})).runFakeAcpAgent(${JSON.stringify(scenarioPath)})`;
  return { command: process.execPath, args: ["-e", run] };
}

export type { FakeAcpScenario, FakeAcpTurn } from "./fake-acp-agent.ts";

/** A symlink `name` to the bun binary in `dir`, so the agent command's file name picks a profile. */
export async function linkFakeAgent(dir: string, name: string): Promise<string> {
  const path = join(dir, name);
  await symlink(process.execPath, path);
  return path;
}
