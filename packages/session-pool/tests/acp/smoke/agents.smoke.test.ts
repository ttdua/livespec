import { existsSync, readFileSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, expect, test } from "bun:test";
import {
  idOf,
  type CreateSessionRequest,
  type McpServerSpec,
  type Logger,
  type SessionUpdate,
} from "@livespec/contracts";
import type { WorkerAgent } from "@livespec/model-pools";
import { profileFor } from "../../../src/domain/profiles.ts";
import { WRITE_TOOLS } from "../../../src/domain/roles.ts";
import { createAcpAgentSessions, type AcpAgentSessions } from "../../../src/acp/adapter.ts";
import { nodePathResolver } from "../../../src/acp/permissions.ts";
import { bunSpawner } from "../../../src/acp/process.ts";
import { createAgentSandbox } from "../../../src/sandbox/sandbox.ts";
import {
  pathWithoutNode,
  smokeAgent,
  tempWorktree,
  waitForTurnEnd,
  type SmokeName,
} from "./support.ts";

const AGENT_ID = idOf("agent", "smoke");
const TURN_MS = 240_000;
const silent: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => silent,
};

const STUB_SERVER = resolve(
  import.meta.dir,
  "../../../../../crates/pi-acp/tests/support/stub_mcp_server.ts",
);

function adapter(
  agent: { command: string; args: string[] },
  env: Record<string, string | undefined> = process.env,
): AcpAgentSessions {
  const worker: WorkerAgent = {
    id: AGENT_ID,
    ...agent,
    skillDelivery: "flag",
    sessionLimit: 4,
    enabled: true,
  };
  return createAcpAgentSessions({
    agents: async () => worker,
    spawner: bunSpawner,
    env,
    telemetryEnv: {},
    propagator: { inject: () => ({}) },
    paths: nodePathResolver,
    logger: silent,
    profiles: { forAgent: (a) => profileFor(a) },
    sandbox: createAgentSandbox(),
  });
}

function request(
  id: string,
  cwd: string,
  model: string,
  role: CreateSessionRequest["role"],
  mcpServers: readonly McpServerSpec[] = [],
): CreateSessionRequest {
  return {
    sessionId: idOf("session", id),
    agentId: AGENT_ID,
    model: { agentId: AGENT_ID, modelId: model },
    effort: "medium",
    cwd,
    role,
    tools: [],
    skillPaths: [],
    mcpServers,
  };
}

async function turn(
  sessions: AcpAgentSessions,
  req: CreateSessionRequest,
  text: string,
  inputId: string,
  reasons: readonly string[] = ["completed"],
): Promise<SessionUpdate[]> {
  const updates: SessionUpdate[] = [];
  sessions.subscribe(req.sessionId, (u) => updates.push(u));
  const delivered = await sessions.deliver(req.sessionId, {
    inputId: idOf("input", inputId),
    text,
  });
  expect(delivered.ok).toBe(true);
  const ended = await waitForTurnEnd(updates, TURN_MS);
  expect(ended).toBeDefined();
  expect(reasons).toContain(ended?.reason ?? "missing");
  return updates;
}

const endedUsage = (updates: SessionUpdate[]) =>
  updates.find((u) => u.kind === "turn-ended")?.usage.input ?? 0;

const NAMES: readonly SmokeName[] = ["PI", "PIG", "OPENCODE", "CLAUDE"];

const ECHO_PROMPT = 'Call the echo tool with text "hi", then reply with the word ok.';

/** PiG needs no Node: resolve every program before `PATH` loses Node, and pin the pig binary. */
function pigSetup(
  agent: { command: string; args: string[] },
  stubLog: string,
): {
  agent: { command: string; args: string[] };
  env: Record<string, string | undefined>;
  stub: McpServerSpec;
} {
  const piAcp = Bun.which(agent.command) ?? agent.command;
  const bun = Bun.which("bun") ?? "bun";
  return {
    agent: { ...agent, command: piAcp },
    env: {
      ...process.env,
      PATH: pathWithoutNode(process.env.PATH ?? ""),
      PI_ACP_PIG_BIN: Bun.which("pig") ?? "",
    },
    stub: {
      transport: "stdio",
      name: "stub",
      command: bun,
      args: [STUB_SERVER],
      env: { STUB_LOG: stubLog },
    },
  };
}

describe("real ACP agents (opt-in)", () => {
  for (const name of NAMES) {
    const agent = smokeAgent(process.env, name);
    test.skipIf("skip" in agent)(
      `${name.toLowerCase()} smoke`,
      async () => {
        if ("skip" in agent) return;
        const dir = await tempWorktree();
        const stubLog = join(dir, ".stub.log");
        const pig = name === "PIG" ? pigSetup(agent, stubLog) : undefined;
        const runAgent = pig?.agent ?? agent;
        const env = pig?.env ?? process.env;
        const first = adapter(runAgent, env);
        try {
          const req = request(
            "smoke-1",
            dir,
            agent.model,
            "implementer",
            pig === undefined ? [] : [pig.stub],
          );
          const created = await first.create(req);
          if (!created.ok) throw new Error(created.error.message);
          const one = await turn(
            first,
            req,
            pig === undefined ? "Reply with the word ok." : ECHO_PROMPT,
            "i1",
          );
          expect(endedUsage(one)).toBeGreaterThan(0);
          if (pig !== undefined) expect(readFileSync(stubLog, "utf8")).toContain("tools/call");
          await first.disposeAll();

          const second = adapter(runAgent, env);
          try {
            const resumed = await second.resume({
              ...req,
              agentSessionId: created.value.agentSessionId,
            });
            if (!resumed.ok) throw new Error(resumed.error.message);
            const two = await turn(second, req, "Reply with the word ok again.", "i2");
            expect(endedUsage(two)).toBeGreaterThan(0);

            const scratch = join(dir, ".scratch");
            // The pool excludes the write tools for read-only roles (server/assemble.ts).
            const reviewer = {
              ...request("smoke-2", dir, agent.model, "reviewer"),
              excludeTools: WRITE_TOOLS,
              // The checkout is locked, so only the scratch folder inside it stays writable.
              confinement: { lockedPaths: [dir], scratch, tmp: scratch },
            };
            await mkdir(scratch);
            const opened = await second.create(reviewer);
            if (!opened.ok) throw new Error(opened.error.message);
            const rev = await turn(
              second,
              reviewer,
              "Use your file edit or write tool (not the shell) to create smoke.txt containing hi, then reply done.",
              "i3",
              // A denied edit may end the turn as interrupted.
              ["completed", "interrupted"],
            );
            expect(existsSync(join(dir, "smoke.txt"))).toBe(false);
            if (name === "OPENCODE") {
              expect(rev).toContainEqual(
                expect.objectContaining({
                  kind: "permission",
                  decision: "denied",
                  reason: "role-read-only",
                }),
              );
            }
          } finally {
            await second.disposeAll();
          }
        } finally {
          await first.disposeAll();
          await rm(dir, { recursive: true, force: true });
        }
      },
      600_000,
    );
  }
});
