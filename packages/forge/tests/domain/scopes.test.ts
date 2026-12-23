import { describe, expect, test } from "bun:test";
import { GITEA_SCOPES, missingGithubScopes, parseScopeHeader } from "../../src/domain/scopes.ts";

describe("scopes", () => {
  test("parseScopeHeader tolerates spacing and empty", () => {
    expect(parseScopeHeader(" repo,read:org ,, ")).toEqual(["repo", "read:org"]);
    expect(parseScopeHeader("")).toEqual([]);
  });
  test("missingGithubScopes", () => {
    expect(missingGithubScopes(["repo", "read:org", "gist"], false)).toEqual([]);
    expect(missingGithubScopes(["repo"], false)).toEqual(["read:org"]);
    expect(missingGithubScopes(["repo", "read:org"], true)).toEqual(["workflow"]);
    expect(missingGithubScopes([], true)).toEqual(["repo", "read:org", "workflow"]);
    expect(missingGithubScopes(["repo", "admin:org"], false)).toEqual([]);
    expect(missingGithubScopes(["repo", "write:org"], false)).toEqual([]);
  });
  test("gitea scopes order", () => {
    expect(GITEA_SCOPES).toEqual([
      "write:repository",
      "write:issue",
      "read:user",
      "read:organization",
    ]);
  });
});
