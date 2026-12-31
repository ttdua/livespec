import { describe, expect, test } from "bun:test";
import { idOf, type RequestKind } from "@livespec/contracts";
import type { RequestView } from "@livespec/requests";
import { requestDialogView } from "../../../apps/web/src/lib/features/requests/domain.ts";
import { at, content, requestView, round } from "./support.ts";

const answerOf = (over: Partial<RequestView> = {}) =>
  requestDialogView(requestView(over), (s) => s).answer;

const later = { blocking: false, onLater: "The default stays" };
const awaiting = { stage: "open", awaitingRevision: true } as const;
const asker = idOf("session", "s-asker");

const unasked = (kind: RequestKind): RequestView => {
  const { asker: _, ...rest } = requestView({ kind });
  return rest;
};

describe("open request", () => {
  test("a question offers its options and an own answer when it allows one", () => {
    expect(answerOf()).toMatchObject({ kind: "form", ownAnswer: true, later: false });
    expect(answerOf({ content: content({ allowOwnAnswer: false }) })).toMatchObject({
      ownAnswer: false,
    });
  });

  test("an option that needs notes says so", () => {
    const options = [
      { id: "skip", label: "Skip", consequence: "c", recommended: false, requiresNotes: true },
    ];

    expect(answerOf({ content: content({ options }) })).toMatchObject({ options });
  });

  test("Answer later is for a non-blocking question only", () => {
    const nonBlocking = content({ ifNotAnswered: later });

    expect(answerOf({ content: nonBlocking })).toMatchObject({ later: true });
    expect(answerOf({ kind: "amendment", content: nonBlocking })).toMatchObject({ later: false });
  });

  test("an open Stuck has neither Answer later nor Request changes", () => {
    expect(answerOf({ kind: "stuck", asker })).toMatchObject({
      later: false,
      requestChanges: false,
    });
  });

  test("Where it is offered", () => {
    const offered = (r: RequestView) => {
      const mode = requestDialogView(r, (s) => s).answer;
      return mode.kind === "form" && mode.requestChanges;
    };

    expect(offered(requestView())).toBe(false);
    for (const kind of ["define-gate", "plan-gate", "ship-gate"] as const) {
      expect(offered(unasked(kind))).toBe(false);
      expect(offered(requestView({ kind, asker }))).toBe(true);
    }
    expect(offered(unasked("shaping-review"))).toBe(true);
    for (const kind of ["stuck", "amendment", "scope-decision"] as const) {
      expect(offered(requestView({ kind, asker }))).toBe(false);
    }
  });
});

describe("request that takes no answer", () => {
  test("awaiting a revision shows the notes of the last changes request", () => {
    const rounds = [round(1, { notes: "Old notes" }), round(2, { notes: "Split the scenario" })];

    expect(answerOf({ kind: "define-gate", state: awaiting, round: 2, rounds })).toEqual({
      kind: "awaiting",
      notes: "Split the scenario",
      comments: [],
    });
  });

  const record = { notes: "behind Nginx", comments: [], at, actor: "user" } as const;

  test("answered shows the option's label", () => {
    const state = { stage: "answered", answer: { ...record, optionId: "real-ip" } } as const;

    expect(answerOf({ state })).toEqual({
      kind: "closed",
      outcome: {
        kind: "answered",
        text: "X-Real-IP",
        notes: "behind Nginx",
        comments: [],
        at: at.toISOString(),
      },
    });
  });

  test("answered with an own answer shows its text", () => {
    const answer = { ...record, optionId: "own", ownAnswer: "Use the socket address" };

    expect(answerOf({ state: { stage: "answered", answer } })).toMatchObject({
      outcome: { text: "Use the socket address" },
    });
  });

  test("withdrawn shows its reason", () => {
    const state = { stage: "withdrawn", reason: "change abandoned", at } as const;

    expect(answerOf({ state })).toEqual({
      kind: "closed",
      outcome: { kind: "withdrawn", reason: "change abandoned", at: at.toISOString() },
    });
  });

  test("a Shaping review closed by a changes request shows the notes of its round", () => {
    const state = { stage: "changes-requested", at } as const;
    const rounds = [round(1, { notes: "Narrow the scope" })];

    expect(answerOf({ kind: "shaping-review", state, rounds })).toEqual({
      kind: "closed",
      outcome: {
        kind: "changes-requested",
        notes: "Narrow the scope",
        comments: [],
        at: at.toISOString(),
      },
    });
  });
});

describe("comments of a request", () => {
  const comments = [{ target: "scenario/s/Burst", label: "Burst", text: "Name the limit" }];
  const rounds = [round(1, { comments })];

  test("Comment on a scenario", () => {
    expect(answerOf({ kind: "define-gate", state: awaiting, rounds })).toMatchObject({
      kind: "awaiting",
      comments,
    });
  });

  test("Comment on a proposed change", () => {
    const answer = { optionId: "approve", notes: "", comments, at, actor: "user" } as const;

    expect(answerOf({ state: { stage: "answered", answer } })).toMatchObject({
      outcome: { kind: "answered", comments },
    });
  });

  test("a closing Request changes shows the comments of its round", () => {
    const state = { stage: "changes-requested", at } as const;

    expect(answerOf({ kind: "shaping-review", state, rounds })).toMatchObject({
      outcome: { kind: "changes-requested", comments },
    });
  });

  test("Comments of an earlier round", () => {
    const view = requestDialogView(requestView({ round: 2, rounds }), (s) => s);

    expect(view.earlier[0]?.outcome.comments).toEqual(comments);
  });
});
