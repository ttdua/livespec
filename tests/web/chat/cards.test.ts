import { expect, test } from "bun:test";
import { changeCardView } from "../../../apps/web/src/lib/features/chat/domain/cards.ts";
import type { RelatedView } from "../../../apps/web/src/lib/features/chat/domain/views.ts";

const related = (changes: RelatedView["changes"]): RelatedView => ({
  waiting: [],
  running: [],
  changes,
  shapings: {},
});

test("Change card content", () => {
  const view = related({
    "per-ip-cap": {
      name: "per-ip-cap",
      state: "phase build",
      statusLine: "phase build",
      waiting: 1,
      closed: false,
    },
  });
  expect(changeCardView("per-ip-cap", view)).toEqual({
    name: "per-ip-cap",
    state: "phase build",
    statusLine: "phase build",
    waiting: "1 waiting",
  });
});

test("an abandoned change has no status line", () => {
  const view = related({
    "per-ip-cap": {
      name: "per-ip-cap",
      state: "abandoned",
      statusLine: "abandoned",
      waiting: 2,
      closed: true,
    },
  });
  expect(changeCardView("per-ip-cap", view)).toEqual({ name: "per-ip-cap", state: "abandoned" });
});

test("an unknown change has no card", () => {
  expect(changeCardView("nope", related({}))).toBeUndefined();
  expect(changeCardView("constructor", related({}))).toBeUndefined();
});
