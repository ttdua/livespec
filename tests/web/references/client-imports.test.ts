import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { clientViolations } from "../support/client-imports.ts";

test("the live chip and its hook reach no server-only code", () => {
  const feature = resolve("apps/web/src/lib/features/references");
  const entries = ["components/LiveChip.svelte", "hooks/use-chip-refresh.svelte.ts"].map((file) =>
    resolve(feature, file),
  );
  expect(clientViolations(entries)).toEqual([]);
});
