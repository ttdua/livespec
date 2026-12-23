import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { PlannedInput } from "../../src/domain/decision.ts";
import type { Request } from "../../src/domain/request.ts";
import { inputEffect } from "../../src/server/input-effect.ts";
import { parseInputEffect } from "../../src/validate/parse-input-effect.ts";

const requestId = idOf("request", "r-1");
const request: Request = {
  id: requestId,
  projectId: idOf("project", "p1"),
  kind: "question",
  subject: { kind: "change", changeId: idOf("change", "c1") },
  origin: {},
  content: {
    ask: "Which address?",
    whyNow: "Blocks the build",
    evidence: [],
    options: [],
    briefing: [],
    allowOwnAnswer: false,
    ifNotAnswered: { blocking: true, onLater: "waits" },
  },
  round: 1,
  revision: 1,
  state: { stage: "open", awaitingRevision: false },
  version: 1,
  openedAt: new Date(0),
};
const plain: PlannedInput = { class: "instruction", key: "request:r-1:msg:1", text: "why?" };
const withTrigger: PlannedInput = {
  class: "answer",
  key: "request:r-1:answer",
  text: "Chose: Socket",
  trigger: { kind: "gate", id: "request:r-1:round:1" },
};

const stored = (input: PlannedInput): unknown =>
  JSON.parse(JSON.stringify(inputEffect(request, input).payload));

describe("parseInputEffect", () => {
  test.each([plain, withTrigger])("a stored payload round-trips: $key", (input) => {
    expect(parseInputEffect(stored(input))).toEqual({ ok: true, value: { requestId, input } });
  });

  test.each([
    { what: "a missing requestId", payload: { input: plain } },
    { what: "an unknown class", payload: { requestId, input: { ...plain, class: "other" } } },
    { what: "an empty key", payload: { requestId, input: { ...plain, key: "" } } },
  ])("$what is malformed-payload", ({ payload }) => {
    const parsed = parseInputEffect(payload);
    expect(!parsed.ok && parsed.error.code).toBe("malformed-payload");
  });
});
