import { describe, expect, test } from "bun:test";
import { choiceLabel, withPick } from "../../../apps/web/src/lib/features/chat/domain/question.ts";
import { withRouting } from "../../../apps/web/src/lib/features/chat/domain/redirect.ts";
import type {
  ChatEntryView,
  ChatPageView,
  RelatedView,
} from "../../../apps/web/src/lib/features/chat/domain/views.ts";

const at = "2026-12-26T00:00:00.000Z";

const related: RelatedView = {
  waiting: [],
  running: [],
  changes: {
    c1: { name: "per-ip-cap", state: "", statusLine: "", waiting: 0, closed: false },
  },
  shapings: { s1: { title: "Rate limits", status: "", open: true } },
};

const message: ChatEntryView = {
  message: { id: "msg-1", author: "user", text: "limit the login too", at, widgets: [] },
  routing: { current: { decision: "reply", at }, history: [] },
  waiting: true,
};

const question: ChatEntryView = {
  message: { id: "msg-2", author: "orchestrator", text: "Where?", at, widgets: [] },
  question: {
    messageId: "msg-1",
    choices: [
      { decision: "attach", changeId: "c1" },
      { decision: "shape", title: "Login limits" },
    ],
    open: true,
  },
};

const page: ChatPageView = { entries: [question, message] };
const entry = (of: ChatPageView, id: string) => of.entries.find((e) => e.message.id === id);

describe("choiceLabel", () => {
  test("Question choices: the labels", () => {
    expect(choiceLabel({ decision: "attach", changeId: "c1" }, related)).toBe("Add to per-ip-cap");
    expect(choiceLabel({ decision: "shape", shapingId: "s1" }, related)).toBe("Add to Rate limits");
    expect(choiceLabel({ decision: "shape", title: "Login limits" }, related)).toBe(
      "Open a Shaping: Login limits",
    );
    expect(choiceLabel({ decision: "reply" }, related)).toBe("Just answer");
  });

  test("Question choices: an unknown item falls back to its id", () => {
    expect(choiceLabel({ decision: "attach", changeId: "gone" }, related)).toBe("Add to gone");
    expect(choiceLabel({ decision: "shape", shapingId: "constructor" }, related)).toBe(
      "Add to constructor",
    );
    expect(choiceLabel({ decision: "attach", changeId: "c1" }, undefined)).toBe("Add to c1");
  });
});

describe("withRouting on a waiting message", () => {
  const to = { decision: "reply", at } as const;

  test("Settled questions: it clears waiting and closes the question at once", () => {
    const next = withRouting(page, "msg-1", to);
    expect(entry(next, "msg-1")?.waiting).toBeUndefined();
    expect(entry(next, "msg-2")?.question?.open).toBe(false);
    expect(entry(next, "msg-2")?.question?.chosen).toBeUndefined();
  });

  test("Settled questions: it closes the question on a page without its message", () => {
    const next = withRouting({ entries: [question] }, "msg-1", to);
    expect(entry(next, "msg-2")?.question?.open).toBe(false);
  });

  test("Settled questions: a page without either is the same page", () => {
    const other = { entries: [question, message] };
    expect(withRouting(other, "msg-9", to)).toBe(other);
  });
});

describe("withPick", () => {
  test("Pick a change: closes the question, marks the choice and redirects the message", () => {
    const next = withPick(page, "msg-2", 0, at);
    expect(entry(next, "msg-2")?.question).toMatchObject({ open: false, chosen: 0 });
    expect(entry(next, "msg-1")?.routing?.current).toEqual({
      decision: "attach",
      changeId: "c1",
      at,
    });
    expect(entry(next, "msg-1")?.waiting).toBeUndefined();
  });

  test("Pick a new Shaping: the page holding the question only is marked", () => {
    const next = withPick({ entries: [question] }, "msg-2", 1, at);
    expect(entry(next, "msg-2")?.question).toMatchObject({ open: false, chosen: 1 });
  });

  test("Pick a change: a page without the question, or a missing choice, is the same page", () => {
    const only = { entries: [message] };
    expect(withPick(only, "msg-2", 0, at)).toBe(only);
    expect(withPick(page, "msg-2", 3, at)).toBe(page);
  });
});
