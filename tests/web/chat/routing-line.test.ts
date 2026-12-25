import { expect, test } from "bun:test";
import { routingLine } from "../../../apps/web/src/lib/features/chat/domain/routing-line.ts";
import type { RoutingView } from "../../../apps/web/src/lib/features/chat/domain/views.ts";

const at = "2026-12-08T00:00:00.000Z";
const view = (decision: RoutingView["decision"], changeId?: string): RoutingView => ({
  decision,
  ...(changeId === undefined ? {} : { changeId }),
  at,
});

test("attach gives an arrow and the change", () => {
  const line = routingLine({ current: view("attach", "per-ip-cap"), history: [] });
  expect(line).toMatchObject({ text: "→", changeId: "per-ip-cap", redirected: false });
});

test("shape, reply and command", () => {
  expect(routingLine({ current: view("shape"), history: [] }).text).toBe("→ Shaping");
  expect(routingLine({ current: view("reply"), history: [] }).text).toBe("→ answered");
  expect(routingLine({ current: view("command"), history: [] }).text).toBe("→ command");
});

test("no record is routing… and offers no redirect", () => {
  expect(routingLine(undefined)).toEqual({
    text: "routing…",
    redirected: false,
    tooltip: [],
    canRedirect: false,
  });
  expect(routingLine({ current: view("reply"), history: [] }).canRedirect).toBe(true);
});

test("redirect history is redirected with a tooltip", () => {
  const line = routingLine({
    current: view("attach", "per-ip-cap"),
    history: [view("reply"), view("shape")],
  });
  expect(line.redirected).toBe(true);
  expect(line.tooltip).toEqual(["→ answered", "→ Shaping"]);
});

test("Waiting for a choice", () => {
  const line = routingLine({ current: view("reply"), history: [] }, true);
  expect(line).toMatchObject({ text: "→ waiting for your choice", canRedirect: true });
  expect(line.changeId).toBeUndefined();
});
