import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { clientViolations } from "../support/client-imports.ts";

test("the timeline domain reaches no server-only code", () => {
  expect(clientViolations([resolve("apps/web/src/lib/features/timelines/domain.ts")])).toEqual([]);
});

test("the timeline hooks reach no server-only code", () => {
  const dir = resolve("apps/web/src/lib/features/timelines/hooks");
  const hooks = readdirSync(dir).map((file) => resolve(dir, file));
  expect(hooks.length).toBeGreaterThan(0);
  expect(clientViolations(hooks)).toEqual([]);
});
