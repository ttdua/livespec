import { describe, expect, test } from "bun:test";
import { validateNewProject } from "../../src/domain/validate-project.ts";

const valid = {
  repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
  integrationBranch: "main",
  connection: "conn",
  orchestratorModel: { agentId: "claude", modelId: "opus" },
};

function paths(input: unknown): string[] {
  const r = validateNewProject(input);
  if (r.ok) throw new Error("expected failure");
  expect(r.error.code).toBe("invalid-settings");
  return r.error.details.issues.map((i) => i.path);
}

describe("validateNewProject", () => {
  test("valid input is returned narrowed", () => {
    const r = validateNewProject(valid);
    expect(r.ok && r.value.repo.owner).toBe("acme");
  });
  test("path traversal owner", () => {
    expect(paths({ ...valid, repo: { ...valid.repo, owner: "acme/../../etc" } })).toEqual([
      "repo.owner",
    ]);
  });
  test("several issues in order", () => {
    expect(
      paths({
        ...valid,
        repo: { ...valid.repo, owner: ".hidden", name: "a\\b" },
        integrationBranch: "",
      }),
    ).toEqual(["repo.owner", "repo.name", "integrationBranch"]);
  });
  test("control char name", () => {
    expect(paths({ ...valid, repo: { ...valid.repo, name: "api\u0007" } })).toEqual(["repo.name"]);
  });
  test("empty host", () => {
    expect(paths({ ...valid, repo: { ...valid.repo, host: "" } })).toEqual(["repo.host"]);
  });
  test("unknown forge", () => {
    expect(paths({ ...valid, repo: { ...valid.repo, forge: "gitlab" } })).toEqual(["repo.forge"]);
  });
  test("empty connection and model", () => {
    expect(
      paths({ ...valid, connection: "", orchestratorModel: { agentId: "", modelId: "" } }),
    ).toEqual(["connection", "orchestratorModel.agentId", "orchestratorModel.modelId"]);
  });
  test("missing connection", () => {
    const { connection: _c, ...rest } = valid;
    expect(paths(rest)).toEqual(["connection"]);
  });
  test("non-object input", () => {
    expect(paths(null)).toContain("repo");
  });
});
