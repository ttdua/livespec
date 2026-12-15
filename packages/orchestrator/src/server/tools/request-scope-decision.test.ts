import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { P1, P2 } from "../../testing/testbed.ts";
import { setupTools, type ToolKit } from "../../testing/tool-kit.ts";

let current: ToolKit | undefined;
const setup = async () => (current = await setupTools());
afterEach(() => current?.dispose());

const args = (extra: object = {}) => ({
  messageId: "msg-1",
  target: "ref:change/c1@1",
  ask: "Amend or open a new change?",
  whyNow: "The plan is approved",
  amendCost: "Replans c1",
  newChangeCost: "A second change to review",
  ...extra,
});
const code = (r: { outcome: string; code?: string }) =>
  r.outcome === "failed" ? r.code : r.outcome;

describe("request_scope_decision", () => {
  test("Scope decision is opened once", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.user("also cover @[x](ref:change/c1@5) the cli", "k1");
    const first = await s.call("request_scope_decision", args());
    const again = await s.call("request_scope_decision", args());
    expect(first.outcome).toBe("ok");
    expect(again).toMatchObject({ outcome: "ok" });
    expect(s.requests.opened).toHaveLength(2);
    expect(s.requests.opened[0]).toMatchObject({
      projectId: P1,
      kind: "scope-decision",
      subject: { kind: "change", changeId: "c1" },
      origin: { phaseKind: "build", phaseId: "build", iteration: 1 },
      key: "scope:p1:msg-1",
      content: {
        options: [
          { id: "amend", label: "Amend this change", consequence: "Replans c1" },
          {
            id: "new-change",
            label: "Open a new change",
            consequence: "A second change to review",
          },
        ],
        ifNotAnswered: {
          blocking: false,
          onLater: "The correction waits; the change continues in its current scope.",
        },
      },
    });
    expect(s.requests.opened[0]).toMatchObject({
      content: {
        evidence: [
          { kind: "change", id: "c1", version: 1 },
          { kind: "change", id: "c1", version: 5 },
        ],
      },
    });
    const id = first.outcome === "ok" ? (first.data as { requestId: string }).requestId : "";
    expect(await s.chat.isOwnRequest(id)).toBe(true);
  });

  test("Refusals of the requests service are returned with their code", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.user("see @[x](ref:change/c404@1)", "k1");
    const original = s.requests.open;
    s.requests.open = async () => ({
      ok: false,
      error: { code: "unresolved-evidence", message: "missing" },
    });
    expect(code(await s.call("request_scope_decision", args()))).toBe("unresolved-evidence");
    s.requests.open = original;
    expect(await s.chat.isOwnRequest("request-1")).toBe(false);
    expect(await s.chat.hasPendingScopeDecision(P1, idOf("change", "c1"))).toBe(false);
  });

  test("the scope decision is marked as own before the request is opened", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.user("fix it", "k1");
    const original = s.requests.open;
    const during: { pending: boolean; own: boolean }[] = [];
    s.requests.open = async (raw) => {
      during.push({
        pending: await s.chat.hasPendingScopeDecision(P1, c1),
        own: await s.chat.isOwnRequest("request-1"),
      });
      return original(raw);
    };
    expect((await s.call("request_scope_decision", args())).outcome).toBe("ok");
    expect(during).toEqual([{ pending: true, own: false }]);
    expect(await s.chat.hasPendingScopeDecision(P1, c1)).toBe(false);
    expect(await s.chat.isOwnRequest("request-1")).toBe(true);
  });

  test("a failed resolve does not mask a successful open", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.user("fix it", "k1");
    s.chat.resolveScopeDecision = async () => {
      throw new Error("disk full");
    };
    expect((await s.call("request_scope_decision", args())).outcome).toBe("ok");
    expect(s.requests.opened).toHaveLength(1);
    expect(JSON.stringify(s.logger.logs)).toContain("scope decision mark not resolved");
  });

  test("a stale pending mark is cleared by start()", async () => {
    const s = await setup();
    const c1 = idOf("change", "c1");
    await s.chat.markScopeDecisionPending(P1, c1, "scope:p1:msg-1");
    await s.service.start();
    expect(await s.chat.hasPendingScopeDecision(P1, c1)).toBe(false);
  });

  test("Incomplete request is refused before any request exists", async () => {
    const s = await setup();
    s.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
    await s.user("fix it", "k1");
    expect((await s.call("request_scope_decision", args({ ask: "" }))).outcome).toBe("invalid");
    expect(s.requests.opened).toHaveLength(0);
  });

  test("not-started, change-closed, change-not-found and message-not-found", async () => {
    const s = await setup();
    s.changes.add({ id: "c2", projectId: P1, stage: "not-started" });
    s.changes.add({ id: "c3", projectId: P1, stage: "closed" });
    s.changes.add({ id: "c9", projectId: P2, stage: "started", mainSession: "s9" });
    await s.user("fix it", "k1");
    const target = (t: string) => args({ target: t });
    expect(code(await s.call("request_scope_decision", target("ref:change/c2@1")))).toBe(
      "not-started",
    );
    expect(code(await s.call("request_scope_decision", target("ref:change/c3@1")))).toBe(
      "change-closed",
    );
    expect(code(await s.call("request_scope_decision", target("ref:change/c404@1")))).toBe(
      "change-not-found",
    );
    expect(code(await s.call("request_scope_decision", target("ref:change/c9@1")))).toBe(
      "change-not-found",
    );
    expect(code(await s.call("request_scope_decision", args({ messageId: "msg-9" })))).toBe(
      "message-not-found",
    );
    expect(s.requests.opened).toHaveLength(0);
  });
});
