import { expect, test } from "bun:test";
import { statusText } from "../../../apps/web/src/lib/features/board/domain/status-text.ts";

test("a status repeated as its only reason shows once", () => {
  expect(statusText({ status: "ready", reasons: ["ready"] })).toBe("ready");
  expect(statusText({ status: "investigating", reasons: ["investigating"] })).toBe(
    "investigating",
  );
});

test("reasons follow the status with a separator", () => {
  expect(statusText({ status: "paused", reasons: ["paused", "CI running"] })).toBe(
    "paused · CI running",
  );
});

test("a different reason stays next to the status", () => {
  expect(statusText({ status: "running", reasons: ["in progress"] })).toBe(
    "running · in progress",
  );
});

test("empty parts are dropped", () => {
  expect(statusText({ status: "ready", reasons: ["", "ready"] })).toBe("ready");
});
