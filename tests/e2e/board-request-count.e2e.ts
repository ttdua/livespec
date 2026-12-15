import { expect, test } from "@playwright/test";
import { boardCalls, resetFixture, seedBoard } from "./support/fixture.ts";
import { measureRequests } from "./support/request-count.ts";

test("Board read / One and twenty rows", async ({ browser, page }) => {
  await page.goto("/");
  const results: Record<string, { requests: number; serviceCalls: number }[]> = {
    changes: [],
    shapings: [],
  };
  for (const count of [1, 20]) {
    await resetFixture(page);
    const { projectId } = await seedBoard(page, "count", count);
    for (const [view, suffix, row] of [
      ["changes", "", `bulk-${count}`],
      ["shapings", "/shapings", `Bulk ${count}`],
    ] as const) {
      const measured = await measureRequests(browser, page, {
        path: `/projects/${projectId}${suffix}`,
        ready: (p) => expect(p.getByRole("link", { name: new RegExp(`${row}\\b`) })).toBeVisible(),
        serviceCalls: async (setup) => (await boardCalls(setup)).reads,
      });
      results[view]?.push(measured);
    }
  }
  for (const [one, twenty] of Object.values(results).map((r) => [r[0], r[1]] as const)) {
    expect(one?.requests).toBeGreaterThan(0);
    expect(twenty?.requests).toBe(one?.requests);
    expect(one?.serviceCalls).toBeGreaterThan(0);
    expect(twenty?.serviceCalls).toBe(one?.serviceCalls);
  }
});
