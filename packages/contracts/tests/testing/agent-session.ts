import { describe, expect, test } from "bun:test";
import { idOf, type InputId, type SessionId } from "../../src/kernel/ids.ts";
import type { TokenUsage } from "../../src/kernel/records.ts";
import type {
  AgentSessionPort,
  CreateSessionRequest,
  SessionUpdate,
} from "../../src/ports/agent-session/port.ts";

export type AgentSessionSubject = {
  sessions: AgentSessionPort;
  request(id: string): CreateSessionRequest;
  /** Later `create` and `resume` calls stay pending: the agent never answers. */
  holdStarts(): Promise<void>;
  finishTurn(id: SessionId, usage?: TokenUsage): Promise<void>;
  receivedInputs(id: SessionId): readonly InputId[];
  /** One entry per received Input: the preamble it came with, `undefined` for none. */
  receivedPreambles(id: SessionId): readonly (string | undefined)[];
};

const i1 = idOf("input", "input-1");
const i2 = idOf("input", "input-2");
const USAGE: TokenUsage = { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 };

/** Yields `n` event-loop turns so a running turn can make progress. */
async function yieldTurns(n: number): Promise<void> {
  for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Polls until `predicate` holds; counts iterations instead of reading a clock. */
async function until(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  for (let i = 0; i < timeoutMs / 10 && !predicate(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(predicate()).toBe(true);
}

function kinds(updates: readonly SessionUpdate[], kind: SessionUpdate["kind"]): SessionUpdate[] {
  return updates.filter((u) => u.kind === kind);
}

export function describeAgentSessionContract(
  label: string,
  setup: () => AgentSessionSubject | Promise<AgentSessionSubject>,
): void {
  async function open() {
    const subject = await setup();
    const req = subject.request("session-1");
    const created = await subject.sessions.create(req);
    if (!created.ok) throw new Error("create failed");
    const updates: SessionUpdate[] = [];
    subject.sessions.subscribe(req.sessionId, (u) => updates.push(u));
    return {
      subject,
      sessions: subject.sessions,
      id: req.sessionId,
      req,
      handle: created.value,
      updates,
    };
  }

  describe(`AgentSessionPort contract: ${label}`, () => {
    test("a new session is idle", async () => {
      const { sessions, id } = await open();
      const state = await sessions.state(id);
      expect(state.ok && state.value).toBe("idle");
    });

    test("delivery to an idle session starts a turn", async () => {
      const { sessions, id, updates } = await open();
      const result = await sessions.deliver(id, { inputId: i1, text: "hello" });
      expect(result.ok && result.value).toBe("started");
      const state = await sessions.state(id);
      expect(state.ok && state.value).toBe("running");
      await until(() => updates.some((u) => u.kind === "turn-started"));
      expect(updates).toContainEqual({ kind: "turn-started", inputIds: [i1] });
    });

    test("delivery to a running session steers without a second turn", async () => {
      const { subject, sessions, id, updates } = await open();
      await sessions.deliver(id, { inputId: i1, text: "a" });
      const steered = await sessions.deliver(id, { inputId: i2, text: "b" });
      expect(steered.ok && steered.value).toBe("steered");
      // Adapters may report their own usage; the suite only checks its shape.
      await subject.finishTurn(id, USAGE);
      await until(() => updates.some((u) => u.kind === "turn-ended"));
      expect(
        updates.map((u) => u.kind).filter((k) => k === "turn-started" || k === "turn-ended"),
      ).toEqual(["turn-started", "turn-ended"]);
      expect(kinds(updates, "turn-started")).toHaveLength(1);
      const ended = kinds(updates, "turn-ended");
      expect(ended).toHaveLength(1);
      expect(ended[0]).toMatchObject({ reason: "completed" });
      const usage = ended[0]?.kind === "turn-ended" ? ended[0].usage : undefined;
      expect(typeof usage?.input).toBe("number");
      expect(typeof usage?.output).toBe("number");
    });

    test("a held turn waits for its control", async () => {
      const { subject, sessions, id, updates } = await open();
      await sessions.deliver(id, { inputId: i1, text: "a" });
      await yieldTurns(3);
      const running = await sessions.state(id);
      expect(running.ok && running.value).toBe("running");
      await subject.finishTurn(id);
      await until(() => updates.some((u) => u.kind === "turn-ended"));
      const idle = await sessions.state(id);
      expect(idle.ok && idle.value).toBe("idle");
    });

    test("repeated delivery is idempotent", async () => {
      const { subject, sessions, id } = await open();
      const first = await sessions.deliver(id, { inputId: i1, text: "a" });
      const second = await sessions.deliver(id, { inputId: i1, text: "a" });
      expect(first.ok && second.ok && first.value === second.value).toBe(true);
      expect(subject.receivedInputs(id)).toEqual([i1]);
    });

    test("repeated delivery during a running turn returns the first result", async () => {
      const { subject, sessions, id } = await open();
      await sessions.deliver(id, { inputId: i1, text: "a" });
      const again = await sessions.deliver(id, { inputId: i1, text: "a" });
      expect(again.ok && again.value).toBe("started");
      expect(subject.receivedInputs(id)).toEqual([i1]);
    });

    test("repeated delivery after the turn ended returns the first result", async () => {
      const { subject, sessions, id, updates } = await open();
      await sessions.deliver(id, { inputId: i1, text: "a" });
      await subject.finishTurn(id);
      await until(() => updates.some((u) => u.kind === "turn-ended"));
      const again = await sessions.deliver(id, { inputId: i1, text: "a" });
      expect(again.ok && again.value).toBe("started");
      expect(subject.receivedInputs(id)).toEqual([i1]);
      const state = await sessions.state(id);
      expect(state.ok && state.value).toBe("idle");
    });

    test("interrupt ends the turn and the session is idle", async () => {
      const { sessions, id, updates } = await open();
      await sessions.deliver(id, { inputId: i1, text: "a" });
      const interrupted = await sessions.interrupt(id);
      expect(interrupted.ok).toBe(true);
      await until(() => updates.some((u) => u.kind === "turn-ended"));
      expect(kinds(updates, "turn-ended")[0]).toMatchObject({ reason: "interrupted" });
      const state = await sessions.state(id);
      expect(state.ok && state.value).toBe("idle");
    });

    test("interrupt on an idle session succeeds", async () => {
      const { sessions, id } = await open();
      const result = await sessions.interrupt(id);
      expect(result.ok).toBe(true);
    });

    test("close ends the session and emits exited", async () => {
      const { sessions, id, updates } = await open();
      const closed = await sessions.close(id);
      expect(closed.ok).toBe(true);
      const state = await sessions.state(id);
      expect(state.ok && state.value).toBe("closed");
      await until(() => updates.some((u) => u.kind === "exited"));
    });

    test("close is idempotent", async () => {
      const { sessions, id } = await open();
      await sessions.close(id);
      const again = await sessions.close(id);
      expect(again.ok).toBe(true);
    });

    test("delivery to a closed session fails with closed", async () => {
      const { sessions, id } = await open();
      await sessions.close(id);
      const result = await sessions.deliver(id, { inputId: i1, text: "a" });
      expect(!result.ok && result.error.code).toBe("closed");
    });

    test("setEffort succeeds on an idle session and fails with closed after close", async () => {
      const { sessions, id } = await open();
      const set = await sessions.setEffort(id, "high");
      expect(set.ok).toBe(true);
      await sessions.close(id);
      const after = await sessions.setEffort(id, "high");
      expect(!after.ok && after.error.code).toBe("closed");
    });

    test("resume after close reopens the session with the same agent session id", async () => {
      const { sessions, id, req, handle } = await open();
      await sessions.close(id);
      const resumed = await sessions.resume({ ...req, agentSessionId: handle.agentSessionId });
      expect(resumed.ok && resumed.value.agentSessionId).toBe(handle.agentSessionId);
      const state = await sessions.state(id);
      expect(state.ok && state.value).toBe("idle");
    });

    test("closing a session that is still being created ends its start", async () => {
      const subject = await setup();
      const { sessions } = subject;
      const req = subject.request("session-1");
      await subject.holdStarts();
      const creating = sessions.create(req);
      expect((await sessions.close(req.sessionId)).ok).toBe(true);
      const created = await creating;
      expect(!created.ok && created.error.code).toBe("closed");
      const result = await sessions.deliver(req.sessionId, { inputId: i1, text: "a" });
      expect(result.ok).toBe(false);
    });

    test("closing a session that is still being resumed ends its start", async () => {
      const { subject, sessions, id, req, handle } = await open();
      await sessions.close(id);
      await subject.holdStarts();
      const resuming = sessions.resume({ ...req, agentSessionId: handle.agentSessionId });
      expect((await sessions.close(id)).ok).toBe(true);
      const resumed = await resuming;
      expect(!resumed.ok && resumed.error.code).toBe("closed");
      const result = await sessions.deliver(id, { inputId: i1, text: "a" });
      expect(!result.ok && result.error.code).toBe("closed");
    });

    test("preamble is received with the first Input only", async () => {
      const subject = await setup();
      const req = { ...subject.request("session-1"), preamble: "P" };
      const created = await subject.sessions.create(req);
      if (!created.ok) throw new Error("create failed");
      const { sessions } = subject;
      const id = req.sessionId;
      const updates: SessionUpdate[] = [];
      sessions.subscribe(id, (u) => updates.push(u));
      await sessions.deliver(id, { inputId: i1, text: "a" });
      await subject.finishTurn(id);
      await until(() => updates.some((u) => u.kind === "turn-ended"));
      await sessions.deliver(id, { inputId: i2, text: "b" });
      expect(subject.receivedPreambles(id)).toEqual(["P", undefined]);
    });

    test("an unknown session is not found", async () => {
      const subject = await setup();
      const unknown = idOf("session", "never-created");
      const result = await subject.sessions.deliver(unknown, { inputId: i1, text: "a" });
      expect(!result.ok && result.error.code).toBe("not-found");
    });

    test("creating an open session id again fails", async () => {
      const { sessions, req } = await open();
      const again = await sessions.create(req);
      expect(!again.ok && again.error.code).toBe("failed");
    });
  });
}
