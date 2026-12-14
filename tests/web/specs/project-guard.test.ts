import { expect, test } from "bun:test";
import { err, idOf, ok, domainError } from "@livespec/contracts";
import { specsProjectId } from "../../../apps/web/src/lib/features/specs/server/project-guard.ts";

const known = idOf("project", "p1");
// oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- only ok-ness is read
const projects = {
  get: async (id: string) =>
    id === known ? ok({}) : err(domainError("project-not-found", "no such project")),
} as never;

test("null for a malformed id and an unknown project", async () => {
  expect(await specsProjectId("not valid!", projects)).toBeNull();
  expect(await specsProjectId("other", projects)).toBeNull();
});

test("the id for a known project", async () => {
  expect(await specsProjectId("p1", projects)).toBe(known);
});
