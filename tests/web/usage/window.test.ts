import { expect, test } from "bun:test";
import { windowRange } from "../../../apps/web/src/lib/features/usage/domain/window.ts";

const now = new Date("2026-12-14T00:00:00Z");

test("windowRange: 7d reaches back seven days", () => {
  expect(windowRange("7d", now)).toEqual({ from: new Date("2026-12-07T00:00:00Z"), to: now });
});

test("windowRange: each window length", () => {
  const days = { "24h": 1, "7d": 7, "30d": 30, "90d": 90 } as const;
  for (const [window, length] of Object.entries(days)) {
    const range = windowRange(window as keyof typeof days, now);
    expect((range.to.getTime() - range.from.getTime()) / 86_400_000).toBe(length);
  }
});
