import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { validateNewRequest } from "../../src/validate/validate-request.ts";
import { shapingReview } from "../server/test-support.ts";

const doc = { kind: "document", id: "d1", version: 1 };
const chg = { kind: "change", id: "c1", version: 1 };
const option = (id: string, extra = {}) => ({
  id,
  label: id,
  consequence: `${id} happens`,
  recommended: false,
  ...extra,
});
const base = {
  projectId: "p1",
  kind: "question",
  subject: { kind: "change", changeId: "c1" },
  origin: { phaseId: "ph1", phaseKind: "build", iteration: 1 },
  content: {
    ask: "Which proxy header?",
    whyNow: "Blocks the unit",
    evidence: [doc],
    options: [option("a"), option("b")],
    ifNotAnswered: { blocking: true, onLater: "Unit stays stuck" },
  },
};
const withContent = (patch: object, top: object = {}) => ({
  ...base,
  ...top,
  content: { ...base.content, ...patch },
});
const missing = (raw: unknown): readonly string[] => {
  const r = validateNewRequest(raw);
  if (r.ok) throw new Error("expected refusal");
  return Array.isArray(r.error.details?.["missing"]) ? r.error.details["missing"] : [];
};
const code = (raw: unknown) => {
  const r = validateNewRequest(raw);
  return r.ok ? "ok" : r.error.code;
};

describe("validateNewRequest", () => {
  test("a complete question is accepted", () => {
    expect(code(base)).toBe("ok");
  });

  test("question without evidence lists evidence", () => {
    const raw = withContent({ evidence: [] });
    expect(code(raw)).toBe("incomplete-request");
    expect(missing(raw)).toEqual(["evidence"]);
  });

  test("every missing field is listed at once", () => {
    const raw = withContent({
      ask: "",
      options: [option("a", { consequence: "" })],
      ifNotAnswered: undefined,
    });
    const m = missing(raw);
    expect(m).toContain("content.ask");
    expect(m).toContain("content.options.0.consequence");
    expect(m).toContain("content.ifNotAnswered");
  });

  test("two recommended options are refused", () => {
    const raw = withContent({
      options: [option("a", { recommended: true }), option("b", { recommended: true })],
    });
    expect(code(raw)).toBe("incomplete-request");
  });

  test("the option id own is reserved", () => {
    const m = missing(withContent({ options: [option("a"), option("own")] }));
    expect(m).toContain("options.1.id");
  });

  test("question without options is refused", () => {
    expect(missing(withContent({ options: [] }))).toContain("options");
  });

  test("plan gate in a build phase is invalid-subject", () => {
    expect(code(withContent({}, { kind: "plan-gate" }))).toBe("invalid-subject");
  });

  test("change subject without origin phase is invalid-subject", () => {
    expect(code({ ...base, origin: {} })).toBe("invalid-subject");
  });

  test("shaping review with a change subject is invalid-subject", () => {
    const subject = { kind: "change", changeId: "c1" };
    expect(code(shapingReview({ subject }))).toBe("invalid-subject");
  });

  test("Shaping review cites only its Shaping", () => {
    const own = { kind: "shaping", id: "s-1", version: 1 };
    const other = { kind: "shaping", id: "s-2", version: 1 };
    expect(code(shapingReview())).toBe("ok");
    for (const evidence of [[other], [own, doc], [doc]]) {
      const raw = shapingReview({}, { evidence });
      expect(code(raw)).toBe("incomplete-request");
      expect(missing(raw)).toEqual(["evidence"]);
    }
  });

  test("a question about a shaping needs no origin", () => {
    const raw = {
      projectId: "p1",
      kind: "question",
      subject: { kind: "shaping", shapingId: "s-1" },
      asker: "sess-4",
      content: base.content,
    };
    expect(code(raw)).toBe("ok");
  });

  test("stuck and define gate about a shaping are invalid-subject", () => {
    const shaping = { kind: "shaping", shapingId: "s-1" };
    expect(code(withContent({}, { kind: "stuck", subject: shaping }))).toBe("invalid-subject");
    expect(code(withContent({}, { kind: "define-gate", subject: shaping }))).toBe(
      "invalid-subject",
    );
  });

  test("define gate citing only a change lists evidence", () => {
    const raw = withContent(
      { evidence: [chg], options: [] },
      { kind: "define-gate", origin: { phaseId: "ph1", phaseKind: "specify", iteration: 1 } },
    );
    expect(code(raw)).toBe("incomplete-request");
    expect(missing(raw)).toEqual(["evidence"]);
  });

  test("ship gate without options gets the single approve option", () => {
    const r = validateNewRequest(
      withContent(
        { options: [] },
        { kind: "ship-gate", origin: { phaseId: "ph9", phaseKind: "ship", iteration: 1 } },
      ),
    );
    expect(r.ok && r.value.content.options.map((o) => o.id)).toEqual(["approve"]);
  });

  test("allowOwnAnswer on stuck is refused", () => {
    const raw = withContent({ allowOwnAnswer: true }, { kind: "stuck" });
    expect(code(raw)).toBe("incomplete-request");
    expect(missing(raw)).toEqual(["allowOwnAnswer"]);
  });

  test("a unit question keeps subject and origin", () => {
    const r = validateNewRequest({
      ...base,
      subject: { kind: "change", changeId: "c1", unitId: "U3" },
      origin: { ...base.origin, unitId: "U3", sessionId: "s-1" },
    });
    expect(r.ok && r.value.subject).toEqual({
      kind: "change",
      changeId: idOf("change", "c1"),
      unitId: idOf("unit", "U3"),
    });
    expect(r.ok && r.value.origin.sessionId).toBe(idOf("session", "s-1"));
  });

  test("non-object input is incomplete", () => {
    expect(code("nope")).toBe("incomplete-request");
  });

  test("a gate citing a requirement and its change is accepted", () => {
    const raw = withContent(
      { evidence: [chg, { kind: "requirement", id: "r1", version: 1 }], options: [] },
      { kind: "define-gate", origin: { phaseId: "ph1", phaseKind: "specify", iteration: 1 } },
    );
    expect(code(raw)).toBe("ok");
  });

  test("an option's requiresNotes defaults to false", () => {
    const r = validateNewRequest(base);
    expect(r.ok && r.value.content.options.map((o) => o.requiresNotes)).toEqual([false, false]);
  });

  test("caller options on a gate are replaced by the single approve option", () => {
    const r = validateNewRequest(
      withContent(
        { options: [option("x"), option("y")] },
        { kind: "ship-gate", origin: { phaseId: "ph9", phaseKind: "ship", iteration: 1 } },
      ),
    );
    expect(r.ok && r.value.content.options.map((o) => o.id)).toEqual(["approve"]);
  });
});
