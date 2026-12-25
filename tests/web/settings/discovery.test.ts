import { expect, test } from "bun:test";
import {
  answered,
  NO_DISCOVERY,
  refusalText,
  started,
} from "../../../apps/web/src/lib/features/settings/domain/discovery.ts";

const old = [{ id: "m-1", name: "M 1" }];
const fresh = [{ id: "m-2", name: "M 2" }];

test("an answer ends the pending state with its models", () => {
  const asked = started(NO_DISCOVERY);
  expect(asked.pending).toBe(true);
  expect(answered(asked, asked.call, { models: fresh })).toMatchObject({
    pending: false,
    models: fresh,
    refusal: null,
  });
});

test("a refusal replaces the models of an earlier answer", () => {
  const first = started(NO_DISCOVERY);
  const second = started(answered(first, first.call, { models: old }));
  expect(answered(second, second.call, { refusal: "no" })).toMatchObject({
    pending: false,
    models: null,
    refusal: "no",
  });
});

test("a late answer of an earlier call changes nothing", () => {
  const first = started(NO_DISCOVERY);
  const second = started(first);
  expect(answered(second, first.call, { models: old })).toBe(second);
  const done = answered(second, second.call, { models: fresh });
  expect(answered(done, first.call, { refusal: "late" })).toBe(done);
});

test("a refused command shows its message, any other failure the fallback", () => {
  const refused = { status: 400, body: { message: "Set a key for this provider first." } };
  expect(refusalText(refused)).toBe("Set a key for this provider first.");
  const fallback = "The provider's models could not be listed.";
  expect(refusalText({ status: 500, body: { message: "Internal Error" } })).toBe(fallback);
  expect(refusalText(new Error("offline"))).toBe(fallback);
});

test("a model id an endpoint lists twice is shown once", () => {
  const asked = started(NO_DISCOVERY);
  expect(answered(asked, asked.call, { models: [...old, ...old] }).models).toHaveLength(1);
});
