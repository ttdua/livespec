import { expect, test } from "bun:test";
import { context } from "../testing/service-kit.ts";
import { idOf } from "@livespec/contracts";
import { inFlightKey, pendingTriggers } from "../../src/server/effort-dedupe.ts";

const t = (id: string) => ({ kind: "chat" as const, id, text: id });

test("pendingTriggers keeps order and drops decided ids", () => {
  expect(pendingTriggers(new Set(["b"]), [t("c"), t("b"), t("a")]).map((x) => x.id)).toEqual([
    "c",
    "a",
  ]);
});

test("inFlightKey is the session id, or the sorted ids without one", () => {
  const ctx = context({ triggers: [t("b"), t("a")] });
  expect(inFlightKey(ctx)).toBe(ctx.sessionId ?? "");
  const { sessionId: _s, ...bare } = ctx;
  expect(inFlightKey(bare)).toBe("a,b");
  expect(inFlightKey({ ...bare, sessionId: idOf("session", "x") })).toBe("x");
});

test("pendingTriggers keeps the first of a duplicate id", () => {
  const dup = [t("a"), { ...t("b"), text: "first" }, { ...t("b"), text: "second" }];
  expect(pendingTriggers(new Set(), dup).map((x) => x.text)).toEqual(["a", "first"]);
});
