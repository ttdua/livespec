import { expect, test } from "bun:test";
import { err, domainError, idOf, ok } from "@livespec/contracts";
import {
  projectSummary,
  type ProjectLookup,
} from "../../../apps/web/src/lib/features/shell/server/project.service.ts";

const known = idOf("project", "p1");
const projects: ProjectLookup = {
  get: async (id: string) =>
    id === known
      ? ok({ id, repo: { host: "h", owner: "acme", name: "demo", forge: "github" } })
      : err(domainError("project-not-found", "no")),
};

test("projectSummary: malformed → null, unknown → null, known → owner/name", async () => {
  expect(await projectSummary(projects, "not an id")).toBeNull();
  expect(await projectSummary(projects, "p2")).toBeNull();
  expect(await projectSummary(projects, "p1")).toEqual({ id: "p1", name: "acme/demo" });
});
