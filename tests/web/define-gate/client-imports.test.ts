import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { clientViolations } from "../support/client-imports.ts";

test("the Define gate view reaches no server-only code", () => {
  const feature = resolve("apps/web/src/lib/features/define-gate");
  const entries = ["index.ts", "domain.ts", "components/DefineGateMain.svelte"].map((file) =>
    resolve(feature, file),
  );
  expect(clientViolations(entries)).toEqual([]);
});
