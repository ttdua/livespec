import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { clientViolations } from "../support/client-imports.ts";

test("the Shaping review view reaches no server-only code", () => {
  const feature = resolve("apps/web/src/lib/features/shaping-review");
  const entries = ["index.ts", "domain.ts", "components/ShapingReviewMain.svelte"].map((file) =>
    resolve(feature, file),
  );
  expect(clientViolations(entries)).toEqual([]);
});
