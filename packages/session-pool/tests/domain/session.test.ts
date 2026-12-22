import { describe, expect, test } from "bun:test";
import { isLive, transition } from "../../src/domain/session.ts";

describe("session state machine", () => {
  test("happy path", () => {
    expect(transition("pending", "launch")).toBe("starting");
    expect(transition("starting", "created")).toBe("idle");
    expect(transition("idle", "turn-start")).toBe("running");
    expect(transition("running", "turn-end")).toBe("idle");
  });
  test("a failed launch fails the session", () => {
    expect(transition("starting", "launch-failed")).toBe("failed");
    expect(transition("pending", "launch-failed")).toBe("failed");
  });
  test("an agent exit fails live sessions", () => {
    for (const s of ["starting", "idle", "running"] as const) {
      expect(transition(s, "agent-exited")).toBe("failed");
    }
  });
  test("stop closes any non-final state", () => {
    for (const s of ["pending", "starting", "idle", "running"] as const) {
      expect(transition(s, "stop")).toBe("closed");
    }
  });
  test("closed and failed are final", () => {
    for (const s of ["closed", "failed"] as const) {
      expect(transition(s, "stop")).toBe("invalid");
      expect(transition(s, "turn-start")).toBe("invalid");
    }
  });
  test("a turn cannot start while running", () => {
    expect(transition("running", "turn-start")).toBe("invalid");
    expect(transition("pending", "turn-start")).toBe("invalid");
  });
  test("live states are starting, idle and running", () => {
    expect(
      (["pending", "starting", "idle", "running", "closed", "failed"] as const).filter(isLive),
    ).toEqual(["starting", "idle", "running"]);
  });
});
