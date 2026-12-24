import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { boardCalls, seedBoard } from "./support/board-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { measureRequests } from "./support/tracking.ts";

test("Board read / One and twenty rows", async ({ launch, screen }) => {
  const results: Record<string, { requests: number; serviceCalls: number }[]> = {
    changes: [],
    shapings: [],
  };
  for (const count of [1, 20]) {
    await resetFixture(screen);
    const { projectId } = await seedBoard(screen, "count", count);
    for (const [view, suffix, row] of [
      ["changes", "", `bulk-${count}`],
      ["shapings", "/shapings", `Bulk ${count}`],
    ] as const) {
      const measured = await measureRequests(launch, screen, {
        path: `/projects/${projectId}${suffix}`,
        ready: (page) => expect(page.getByRole("link", new RegExp(`${row}\\b`))).toBeVisible(),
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
