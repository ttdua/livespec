import { expect, test } from "bun:test";
import { issuesAt } from "../../../apps/web/src/lib/features/settings/domain/issues.ts";

test("an issue shows on its own row and field only", () => {
  const issue = { path: ["models", 1, "name"], message: "must be a non-empty string" };
  expect(issuesAt([issue], ["models", 1, "name"])).toEqual([issue]);
  expect(issuesAt([issue], ["models", 0, "name"])).toEqual([]);
  expect(issuesAt([issue], ["models", 1, "id"])).toEqual([]);
  expect(issuesAt(undefined, ["models"])).toEqual([]);
});
