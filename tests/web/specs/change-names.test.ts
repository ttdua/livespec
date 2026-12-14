import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { changeNamesFrom } from "../../../apps/web/src/lib/features/specs/server/change-names.ts";

test("maps change ids to names through listChanges", async () => {
  const p = idOf("project", "p1");
  const a = idOf("change", "a");
  const seen: string[] = [];
  const names = changeNamesFrom({
    listChanges: async (project) => {
      seen.push(project);
      // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- only id and name are read
      return [{ id: a, name: "seed-docs" }] as never;
    },
  });
  expect([...(await names.names(p))]).toEqual([[a, "seed-docs"]]);
  expect(seen).toEqual([p]);
});
