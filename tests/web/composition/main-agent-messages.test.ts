import { describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok, type SessionId } from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";
import type { SessionPool } from "@livespec/session-pool/server";
import { baseRunReportsOf } from "../../../apps/web/src/lib/server/composition/main-agent-messages.ts";

const MESSAGE = {
  projectId: idOf("project", "p1"),
  changeId: idOf("change", "c1"),
  key: "units:base-runs:c1:1",
  text: "The base runs of the plan have ended.",
};
const MAIN = idOf("session", "s1");

type Enqueue = Parameters<SessionPool["enqueue"]>;

function reports(main: SessionId | undefined, refusal?: "session-not-found" | "invalid-input") {
  const enqueued: Enqueue[] = [];
  const warnings: unknown[] = [];
  const port = baseRunReportsOf(
    { current: async () => main },
    () => ({
      enqueue: async (...args: Enqueue) => {
        enqueued.push(args);
        // The port reads only whether it was stored.
        return refusal === undefined ? ok({} as never) : err(domainError(refusal, "not stored"));
      },
    }),
    { ...noopLogger, warn: (msg, fields) => void warnings.push([msg, fields]) },
  );
  return { port, enqueued, warnings };
}

describe("the message about ended base runs", () => {
  test("is a signal to the main session, delivered in the background", async () => {
    const { port, enqueued } = reports(MAIN);
    await port.send(MESSAGE);
    expect(enqueued).toEqual([
      [
        MAIN,
        {
          projectId: MESSAGE.projectId,
          class: "signal",
          text: MESSAGE.text,
          idempotencyKey: MESSAGE.key,
        },
        undefined,
        { delivery: "background" },
      ],
    ]);
  });

  const skipped = (sessionId?: SessionId) => [
    "base run report skipped",
    {
      changeId: MESSAGE.changeId,
      projectId: MESSAGE.projectId,
      ...(sessionId && { sessionId }),
      code: "no-main-session",
    },
  ];

  test("is dropped with a warning without a main session", async () => {
    const { port, enqueued, warnings } = reports(undefined);
    await port.send(MESSAGE);
    expect(enqueued).toEqual([]);
    expect(warnings).toEqual([skipped()]);
  });

  test("is dropped with a warning when the main session is gone", async () => {
    const { port, warnings } = reports(MAIN, "session-not-found");
    expect(await port.send(MESSAGE)).toBeUndefined();
    expect(warnings).toEqual([skipped(MAIN)]);
  });

  test("rejects when it cannot be stored, so that the effect is retried", async () => {
    await expect(reports(MAIN, "invalid-input").port.send(MESSAGE)).rejects.toThrow(
      "invalid-input",
    );
  });
});
