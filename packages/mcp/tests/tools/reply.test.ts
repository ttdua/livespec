import { describe, expect, test } from "bun:test";
import { domainError } from "@livespec/contracts";
import { mainBinding, S1, setup, shapingBinding, VALID_ARGS } from "./main-agent-setup.ts";

const recorded = [{ by: S1, request: "rq-1", text: "The limit is per address." }];

describe("Reply tool", () => {
  test("both roles reply in the request's thread", async () => {
    const s = setup();
    for (const binding of [mainBinding, shapingBinding]) {
      expect(await s.call("reply_to_request", VALID_ARGS.reply_to_request, binding)).toEqual({
        outcome: "ok",
        data: {},
      });
    }
    expect(s.ports.calls.replies).toEqual(recorded);
    expect(s.shaping.calls.replies).toEqual(recorded);
  });

  test("request-not-found and not-the-asker are passed on", async () => {
    const s = setup();
    for (const code of ["request-not-found", "not-the-asker"]) {
      s.ports.refuseNext("reply", domainError(code, code));
      s.shaping.refuseNext("reply", domainError(code, code));
      for (const binding of [mainBinding, shapingBinding]) {
        expect(await s.call("reply_to_request", VALID_ARGS.reply_to_request, binding)).toEqual({
          outcome: "failed",
          code,
          message: code,
        });
      }
    }
  });

  test("the text is 1 to 4000 characters", async () => {
    const s = setup();
    for (const text of ["", "x".repeat(4001)]) {
      expect((await s.call("reply_to_request", { request: "rq-1", text })).outcome).toBe("invalid");
    }
    expect(s.writes()).toBe(0);
  });
});
