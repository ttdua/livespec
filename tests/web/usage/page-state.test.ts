import { expect, test } from "bun:test";
import {
  parsePageState,
  toSearch,
} from "../../../apps/web/src/lib/features/usage/domain/page-state.ts";

const parse = (query: string) => parsePageState(new URLSearchParams(query));
const P1 = "0b9f1c0e-5a3c-4d2e-8f10-2f6c9a7d1b11";
const C1 = "7d1f3a52-9c44-4e7b-a0d5-3b8e61f2c4aa";

test("defaults", () => {
  expect(parse("")).toEqual({ view: "cost", window: "7d", by: "provider" });
});

test("by=day falls back to provider", () => {
  expect(parse("by=day").by).toBe("provider");
});

test("round-trips a full state", () => {
  const state = parse("view=breakdown&window=30d&by=model");
  expect(state).toEqual({ view: "breakdown", window: "30d", by: "model" });
  expect(parse(toSearch(state))).toEqual(state);
});

test("malformed project is ignored", () => {
  expect(parse("project=not-an-id").projectId).toBeUndefined();
});

test("change without project is dropped", () => {
  expect(parse(`change=${C1}`).changeId).toBeUndefined();
});

test("unknown view and window fall back", () => {
  expect(parse("view=x&window=1y")).toEqual({ view: "cost", window: "7d", by: "provider" });
});

test("toSearch omits defaults", () => {
  expect(toSearch({ view: "cost", window: "7d", by: "provider" })).toBe("");
  expect(toSearch({ view: "tokens", window: "7d", by: "provider" })).toBe("?view=tokens");
});

test("project and change ids are kept", () => {
  const state = parse(`project=${P1}&change=${C1}`);
  expect(state.projectId).toBe(P1);
  expect(state.changeId).toBe(C1);
  expect(parse(toSearch(state))).toEqual(state);
});
