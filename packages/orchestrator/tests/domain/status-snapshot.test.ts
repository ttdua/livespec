import { expect, test } from "bun:test";
import { estimateTokens } from "../../src/domain/context-budget.ts";
import { fitStatus, type StatusSnapshot } from "../../src/domain/status-snapshot.ts";

const day = (n: number) => new Date(Date.UTC(2027, 0, 1) + n * 86_400_000);

const snapshot = (open: number, closed: number): StatusSnapshot => ({
  project: "acme/shop",
  open: Array.from({ length: open }, (_, i) => ({
    kind: "change" as const,
    id: `open-${i}`,
    title: `Limit the logins of user group ${i}`,
    status: "running",
    openedAt: day(i),
  })),
  closed: Array.from({ length: closed }, (_, i) => ({
    id: `done-${i}`,
    name: `old-change-${i}`,
    outcome: "merged",
    closedAt: day(i),
  })),
});

const shownIds = (lines: readonly string[], prefix: string) =>
  lines.flatMap((l) => l.match(new RegExp(`\\b${prefix}-\\d+\\b`))?.[0] ?? []);

test("Snapshot over its limit", () => {
  const fitted = fitStatus(snapshot(200, 50), 3200);
  const open = shownIds(fitted.lines, "open");
  expect(estimateTokens(fitted.lines.join("\n"))).toBeLessThanOrEqual(3200);
  expect(shownIds(fitted.lines, "done")).toEqual([]);
  expect(open.length).toBeGreaterThan(0);
  expect(open).toEqual(
    Array.from({ length: open.length }, (_, i) => `open-${200 - open.length + i}`),
  );
  expect(fitted.missingOpen).toBe(200 - open.length);
  expect(fitted.missingClosed).toBe(50);
  expect(fitted.lines.at(-1)).toBe(
    `Not shown: ${fitted.missingOpen} open items (get_status), 50 closed changes (search_project).`,
  );
});

test("closed changes closed earliest are left out first", () => {
  const all = fitStatus(snapshot(2, 10), 10_000);
  const fitted = fitStatus(snapshot(2, 10), estimateTokens(all.lines.join("\n")) - 20);
  const done = shownIds(fitted.lines, "done");
  expect(fitted.missingOpen).toBe(0);
  expect(fitted.missingClosed).toBeGreaterThan(0);
  expect(done).toEqual(Array.from({ length: done.length }, (_, i) => `done-${9 - i}`));
});

test("an exact fit reports nothing missing", () => {
  const all = fitStatus(snapshot(5, 3), 10_000);
  const exact = fitStatus(snapshot(5, 3), estimateTokens(all.lines.join("\n")));
  expect(exact).toEqual(all);
  expect(exact.missingOpen).toBe(0);
  expect(exact.missingClosed).toBe(0);
  expect(exact.lines.join("\n")).not.toContain("Not shown");
});

test("lines name the project and each item, open ones oldest first", () => {
  const given = snapshot(2, 1);
  const open = [{ ...given.open[1]!, issues: [4, 7], title: "two\nlines" }, given.open[0]!];
  expect(fitStatus({ ...given, open }, 1000).lines).toEqual([
    "Project acme/shop",
    "change open-0 [running] Limit the logins of user group 0",
    "change open-1 [running] two lines (issues #4, #7)",
    "closed change done-0 [merged] old-change-0",
  ]);
});
