import { afterEach, beforeEach, expect, test } from "bun:test";
import { ok } from "@livespec/contracts";
import { decideReply } from "../../src/domain/thread.ts";
import { decideWithdraw } from "../../src/domain/rounds.ts";
import { runCommand } from "../../src/server/run-command.ts";
import {
  S1,
  codeOf,
  must,
  question,
  setupRequests,
  withdrawStored,
  type Harness,
} from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupRequests();
});
afterEach(() => h.dispose());

const span = { setAttribute: () => {}, recordError: () => {} };

test("a write lost between read and unit is re-decided once on the stored request", async () => {
  const r = must(await h.service.open(question()));
  let gathered = 0;
  const res = await runCommand(h.deps, span, r.id, {
    gather: async () => {
      gathered += 1;
      // A concurrent writer closes the request after the first read.
      if (gathered === 1) await withdrawStored(h, r.id);
      return ok(undefined);
    },
    decide: (request, _facts, f) => decideReply(request, S1, "late", S1, f),
  });
  expect(gathered).toBe(2);
  expect(codeOf(res)).toBe("request-closed");
  expect(await h.repo().thread(r.id)).toEqual([]);
});

test("events publish after commit and a no-op decision publishes nothing", async () => {
  const r = must(await h.service.open(question()));
  const decide = (request: typeof r) =>
    runCommand(h.deps, span, request.id, {
      gather: async () => ok(undefined),
      decide: (stored, _facts, f) => decideWithdraw(stored, "gone", f),
    });
  must(await decide(r));
  must(await decide(r));
  expect(h.eventTypes()).toEqual(["request.opened", "request.withdrawn"]);
});
