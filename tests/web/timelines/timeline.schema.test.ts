import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import type {
  ChangeBody,
  RowDetail,
  SessionBody,
  ShapingBody,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";
import {
  changeBodySchema,
  rowDetailSchema,
  sessionBodySchema,
  shapingBodySchema,
} from "../../../apps/web/src/lib/features/timelines/schemas/body.schema.ts";
import {
  activityArgSchema,
  activityDetailArgSchema,
  itemPageArgSchema,
  sessionIdSchema,
  stopSessionSchema,
  threadArgSchema,
  timelineActionSchema,
  timelineRefSchema,
} from "../../../apps/web/src/lib/features/timelines/schemas/timeline.schema.ts";

const accepts = (schema: v.GenericSchema, input: unknown): boolean =>
  v.safeParse(schema, input).success;

const MALFORMED_IDS = ["", "a b", "a\nb", "a\u0000b", "x".repeat(201), 7, undefined];

describe("arguments", () => {
  test("well formed arguments pass", () => {
    expect(accepts(timelineRefSchema, { kind: "change", id: "c1" })).toBe(true);
    expect(accepts(timelineRefSchema, { kind: "shaping", id: "x".repeat(200) })).toBe(true);
    expect(accepts(activityArgSchema, { sessionId: "s1" })).toBe(true);
    expect(accepts(activityArgSchema, { sessionId: "s1", before: 1 })).toBe(true);
    expect(accepts(activityDetailArgSchema, { sessionId: "s1", seq: 1 })).toBe(true);
    expect(accepts(sessionIdSchema, "s1")).toBe(true);
    expect(accepts(threadArgSchema, { shapingId: "sh1" })).toBe(true);
    expect(accepts(threadArgSchema, { shapingId: "sh1", cursor: "abc" })).toBe(true);
    expect(accepts(itemPageArgSchema, { projectId: "p1", kind: "change", id: "c1" })).toBe(true);
    expect(accepts(stopSessionSchema, { sessionId: "s1" })).toBe(true);
    for (const action of ["pause", "resume", "interrupt", "new-session"]) {
      expect(accepts(timelineActionSchema, { kind: "change", id: "c1", action })).toBe(true);
    }
  });

  test.each(MALFORMED_IDS)("the malformed id %p is refused", (id) => {
    expect(accepts(timelineRefSchema, { kind: "change", id })).toBe(false);
    expect(accepts(activityArgSchema, { sessionId: id })).toBe(false);
    expect(accepts(activityDetailArgSchema, { sessionId: id, seq: 1 })).toBe(false);
    expect(accepts(sessionIdSchema, id)).toBe(false);
    expect(accepts(threadArgSchema, { shapingId: id })).toBe(false);
    expect(accepts(timelineActionSchema, { kind: "change", id, action: "pause" })).toBe(false);
    expect(accepts(stopSessionSchema, { sessionId: id })).toBe(false);
  });

  test.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "1"])(
    "%p is no activity position",
    (seq) => {
      expect(accepts(activityArgSchema, { sessionId: "s1", before: seq })).toBe(false);
      expect(accepts(activityDetailArgSchema, { sessionId: "s1", seq })).toBe(false);
    },
  );

  test("Malformed argument: a page size cannot be asked for", () => {
    expect(accepts(activityArgSchema, { sessionId: "s1", limit: 1000 })).toBe(false);
  });

  test("extra keys are refused", () => {
    const extra = { extra: true };
    expect(accepts(timelineRefSchema, { kind: "change", id: "c1", ...extra })).toBe(false);
    expect(accepts(activityDetailArgSchema, { sessionId: "s1", seq: 1, ...extra })).toBe(false);
    expect(accepts(threadArgSchema, { shapingId: "sh1", ...extra })).toBe(false);
    expect(accepts(stopSessionSchema, { sessionId: "s1", ...extra })).toBe(false);
    expect(
      accepts(timelineActionSchema, { kind: "change", id: "c1", action: "pause", actor: "agent" }),
    ).toBe(false);
  });

  test("an unknown kind or action is refused", () => {
    expect(accepts(timelineRefSchema, { kind: "session", id: "s1" })).toBe(false);
    expect(accepts(itemPageArgSchema, { projectId: "p1", kind: "session", id: "s1" })).toBe(false);
    expect(accepts(timelineActionSchema, { kind: "change", id: "c1", action: "abandon" })).toBe(
      false,
    );
  });

  test("a page link with a malformed id passes, to be answered as an unknown item", () => {
    expect(accepts(itemPageArgSchema, { projectId: "p1", kind: "change", id: "a b" })).toBe(true);
  });
});

/** `T` without `readonly`, each optional field marked so that a missing one shows. */
type Plain<T> = T extends readonly (infer I)[]
  ? Plain<I>[]
  : T extends object
    ? {
        -readonly [K in keyof T]-?: Partial<Pick<T, K>> extends Pick<T, K>
          ? { optional: Plain<T[K]> }
          : Plain<T[K]>;
      }
    : T;
type Same<A, B> = [Plain<A>, Plain<B>] extends [Plain<B>, Plain<A>] ? true : false;

/** Fails the type check when a schema and the type of its body differ in any field. */
const agreement: {
  change: Same<v.InferOutput<typeof changeBodySchema>, ChangeBody>;
  shaping: Same<v.InferOutput<typeof shapingBodySchema>, ShapingBody>;
  session: Same<v.InferOutput<typeof sessionBodySchema>, SessionBody>;
  detail: Same<v.InferOutput<typeof rowDetailSchema>, RowDetail>;
} = { change: true, shaping: true, session: true, detail: true };

/** The comparison itself notices a missing optional field, which assignability would not. */
const noticesOptional: Same<{ a: string }, { a: string; b?: string }> = false;

describe("bodies", () => {
  const change: ChangeBody = {
    projectId: "p1",
    status: "blocked",
    reasons: ["waits for login"],
    actions: ["pause", "new-session"],
    groups: [
      {
        id: "sessions",
        label: "Sessions",
        items: [
          { kind: "dialog", ref: { kind: "session", id: "s1" }, title: "main", state: "idle" },
          { kind: "reference", ref: "ref:issue/12", label: "#12", note: "source" },
          { kind: "reference", label: "Cap (add)", itemKind: "requirement" },
        ],
      },
    ],
  };

  test("schema output and type agree", () => {
    expect(Object.values(agreement)).toEqual([true, true, true, true]);
    expect(noticesOptional).toBe(false);
  });

  test("a body keeps every field", () => {
    const shaping: ShapingBody = {
      ...change,
      findings: [{ seq: 1, claim: "no cap", status: "confirmed", evidence: ["src/a.ts:12"] }],
      outcome: { kind: "approved", changes: [{ label: "login", ref: "ref:change/c1" }] },
    };
    const session: SessionBody = {
      projectId: "p1",
      label: "main",
      role: "main",
      state: "idle",
      agent: "pi",
      model: "m",
      effort: "high",
      startedAt: "2026-12-20T10:00:00.000Z",
      endedAt: "2026-12-20T11:00:00.000Z",
      held: true,
      canStop: false,
      groups: [],
    };
    const detail: RowDetail = {
      brief: [{ kind: "text", text: "go" }],
      report: [
        { kind: "output", text: "red", cut: true },
        { kind: "list", items: ["a"] },
      ],
      documents: [
        { kind: "references", items: [{ label: "x", ref: "ref:change/c1" }] },
        { kind: "replaced" },
      ],
    };
    expect(v.parse(changeBodySchema, change)).toEqual<unknown>(change);
    expect(v.parse(shapingBodySchema, shaping)).toEqual<unknown>(shaping);
    expect(v.parse(sessionBodySchema, session)).toEqual<unknown>(session);
    expect(v.parse(rowDetailSchema, detail)).toEqual<unknown>(detail);
  });
});
