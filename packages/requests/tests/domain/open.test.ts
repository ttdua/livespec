import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { decideOpen } from "../../src/domain/open.ts";
import { validateNewRequest } from "../../src/validate/validate-request.ts";
import { must, shapingReview } from "../server/test-support.ts";
import { facts, rid, valid } from "./testkit.ts";

describe("decideOpen", () => {
  test("opens in round 1, revision 1, version 1 with a change id", () => {
    const o = decideOpen(valid(), rid, facts());
    expect(o.request).toMatchObject({ id: rid, round: 1, revision: 1, version: 1 });
    expect(o.request.state).toEqual({ stage: "open", awaitingRevision: false });
    expect(o.rounds).toEqual([{ round: 1, content: o.request.content, outcome: "open" }]);
    expect(o.events).toHaveLength(1);
    expect(o.events[0]).toMatchObject({
      type: "request.opened",
      payload: { requestId: rid, kind: "question", changeId: idOf("change", "c1") },
    });
  });
  test("a shaping subject publishes the shaping id", () => {
    const shapingId = idOf("shaping", "s-1");
    const o = decideOpen(must(validateNewRequest(shapingReview())), rid, facts());
    expect(o.events[0]?.payload).toMatchObject({ shapingId });
    expect(o.events[0]?.payload).not.toHaveProperty("changeId");
  });
});
