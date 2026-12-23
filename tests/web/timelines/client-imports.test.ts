import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { clientViolations } from "../support/client-imports.ts";

test("the timeline domain reaches no server-only code", () => {
  expect(clientViolations([resolve("apps/web/src/lib/features/timelines/domain.ts")])).toEqual([]);
});
