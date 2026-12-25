import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { clientViolations } from "../support/client-imports.ts";

test("the request domain and schemas reach no server-only code", () => {
  const feature = resolve("apps/web/src/lib/features/requests");
  const schemas = readdirSync(resolve(feature, "schemas")).map((file) =>
    resolve(feature, "schemas", file),
  );
  expect(schemas.length).toBeGreaterThan(0);
  expect(clientViolations([resolve(feature, "domain.ts"), ...schemas])).toEqual([]);
});
