import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf } from "@livespec/contracts";
import {
  changeStatesOf,
  readChangeState,
  type StateSources,
} from "../../../../apps/web/src/lib/server/composition/change-agent/states.ts";
import {
  ChangesToken,
  RequestsToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { requestedGate, writeDrafts } from "./gate-support.ts";
import { agentHarness, userAnswers, type AgentWorld } from "./support.ts";

const harness = agentHarness();
afterEach(() => harness.cleanUp());

const read = (w: AgentWorld) => changeStatesOf(w.app).read(w.changeId);

describe("the state of a change for its agent's tools", () => {
  test("holds the phase, its gate, the pause and the approval", async () => {
    const w = await harness.started();
    const open = {
      stage: "started" as const,
      paused: false,
      phase: { id: "define", kind: "specify" as const, iteration: 1, gate: "human" as const },
      gateApproved: false,
    };
    expect(await read(w)).toEqual(open);
    await writeDrafts(w);
    const gate = await requestedGate(w);
    await userAnswers(w.app).approve(gate.requestId);
    expect((await w.app.resolve(ChangesToken).pause(w.changeId, "user")).ok).toBe(true);
    expect(await read(w)).toEqual({ ...open, paused: true, gateApproved: true });
  });

  test("is closed after an abandon and nothing for an unknown change", async () => {
    const w = await harness.started();
    expect(await changeStatesOf(w.app).read(idOf("change", "nope"))).toBeUndefined();
    expect((await w.app.resolve(ChangesToken).abandon(w.changeId, "user")).ok).toBe(true);
    expect(await read(w)).toEqual({ stage: "closed" });
  });

  test("is closed when the change is abandoned while it is read", async () => {
    const w = await harness.started();
    const changes = w.app.resolve(ChangesToken);
    const racing: StateSources = {
      requests: w.app.resolve(RequestsToken),
      changes: {
        get: (id) => changes.get(id),
        phaseGate: async (id) => {
          await changes.abandon(id, "user");
          return changes.phaseGate(id);
        },
      },
    };
    expect(await readChangeState(racing, w.changeId)).toEqual({ stage: "closed" });
  });

  test("throws when the pinned pack of a started change is not installed", async () => {
    const w = await harness.started();
    const changes = w.app.resolve(ChangesToken);
    const broken: StateSources = {
      requests: w.app.resolve(RequestsToken),
      changes: {
        get: (id) => changes.get(id),
        phaseGate: async () => err(domainError("pack-not-installed", "no such version")),
      },
    };
    await expect(readChangeState(broken, w.changeId)).rejects.toThrow("pack-not-installed");
  });
});
