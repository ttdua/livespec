import { expect, test } from "bun:test";
import { POOL_SESSION_STATES, type PoolSessionState } from "@livespec/session-pool";
import { SESSION_ROLES } from "@livespec/contracts";
import {
  canStop,
  changeActions,
  shapingActions,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";
import { abandoned, at, changeOf, merged, sessionOf, shapingOf, started } from "./support.ts";

const running = sessionOf("m", { state: "running" });
const idle = sessionOf("m");

test("a started change", () => {
  const change = changeOf(started("build"));
  expect(changeActions(change, idle)).toEqual(["pause", "new-session"]);
  expect(changeActions(change, undefined)).toEqual(["pause", "new-session"]);
  expect(changeActions(change, running)).toEqual(["pause", "interrupt", "new-session"]);
});

test("a paused change whose turn still runs", () => {
  const change = changeOf(started("build", 1, true));
  expect(changeActions(change, idle)).toEqual(["resume", "new-session"]);
  expect(changeActions(change, running)).toEqual(["resume", "interrupt", "new-session"]);
});

test("a change that is not started or is closed has none", () => {
  for (const state of [{ stage: "not-started" } as const, merged, abandoned]) {
    expect(changeActions(changeOf(state), running)).toEqual([]);
  }
});

test("a Shaping offers a new session only while active and without one", () => {
  const offered = (state: PoolSessionState) =>
    shapingActions(shapingOf(), [sessionOf("s", { role: "shaping", state })]).length > 0;
  expect(shapingActions(shapingOf(), [])).toEqual(["new-session"]);
  expect(POOL_SESSION_STATES.filter(offered)).toEqual(["resting", "closed", "failed"]);
  expect(
    shapingActions(shapingOf(), [sessionOf("s", { role: "scout", state: "running" })]),
  ).toEqual(["new-session"]);
  expect(shapingActions(shapingOf({ state: { stage: "queued" } }), [])).toEqual([]);
  const declined = { stage: "declined", closedAt: at(1), reason: "no" } as const;
  expect(shapingActions(shapingOf({ state: declined }), [])).toEqual([]);
});

test("only a pending or live subagent can be stopped, not a resting one", () => {
  const roles = SESSION_ROLES.filter((role) => canStop(sessionOf("s", { role })));
  expect(roles).toEqual(["scout", "implementer", "reviewer", "verifier"]);
  const states = POOL_SESSION_STATES.filter((state) =>
    canStop(sessionOf("s", { role: "scout", state })),
  );
  expect(states).toEqual(["pending", "starting", "idle", "running"]);
});
