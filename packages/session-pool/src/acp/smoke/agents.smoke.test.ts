import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import {
  idOf,
  type CreateSessionRequest,
  type Logger,
  type SessionUpdate,
} from "@livespec/contracts";
import type { WorkerAgent } from "@livespec/model-pools";
import { profileFor } from "../../domain/profiles.ts";
import { WRITE_TOOLS } from "../../domain/roles.ts";
import { createAcpAgentSessions, type AcpAgentSessions } from "../adapter.ts";
import { nodePathResolver } from "../permissions.ts";
import { bunSpawner } from "../process.ts";
import { smokeAgent, tempWorktree, waitForTurnEnd, type SmokeName } from "./support.ts";

const AGENT_ID = idOf("agent", "smoke");
const TURN_MS = 240_000;
const silent: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => silent,
};

function adapter(agent: { command: string; args: string[] }): AcpAgentSessions {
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
    env: process.env,
    telemetryEnv: {},
    propagator: { inject: () => ({}) },
    paths: nodePathResolver,
    logger: silent,
    profiles: { forAgent: (a) => profileFor(a) },
  });
}

function request(
  id: string,
  cwd: string,
  model: string,
  role: CreateSessionRequest["role"],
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
    mcpServers: [],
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

const NAMES: readonly SmokeName[] = ["PI", "OPENCODE", "CLAUDE"];

describe("real ACP agents (opt-in)", () => {
  for (const name of NAMES) {
    const agent = smokeAgent(process.env, name);
    test.skipIf("skip" in agent)(
      `${name.toLowerCase()} smoke`,
      async () => {
        if ("skip" in agent) return;
        const dir = await tempWorktree();
        const first = adapter(agent);
        try {
          const req = request("smoke-1", dir, agent.model, "implementer");
          const created = await first.create(req);
          if (!created.ok) throw new Error(created.error.message);
          const one = await turn(first, req, "Reply with the word ok.", "i1");
          expect(endedUsage(one)).toBeGreaterThan(0);
          await first.disposeAll();

          const second = adapter(agent);
          try {
            const resumed = await second.resume({
              ...req,
              agentSessionId: created.value.agentSessionId,
            });
            if (!resumed.ok) throw new Error(resumed.error.message);
            const two = await turn(second, req, "Reply with the word ok again.", "i2");
            expect(endedUsage(two)).toBeGreaterThan(0);

            // The pool excludes the write tools for read-only roles (server/assemble.ts).
            const reviewer = {
              ...request("smoke-2", dir, agent.model, "reviewer"),
              excludeTools: WRITE_TOOLS,
            };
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
