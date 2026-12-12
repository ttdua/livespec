import { describe, expect, test } from "bun:test";
import { githubAccount, giteaAccount } from "./account.ts";
import { githubFix, giteaFix } from "./fixes.ts";
import { GITEA_SCOPES } from "./scopes.ts";

const bob = githubAccount({ host: "github.com", user: "bob" });
const work = giteaAccount({ name: "work", url: "https://git.example:3000", user: "d", token: "" });
if (work === undefined) throw new Error("fixture");

describe("fixes", () => {
  test("githubFix single scope", () => {
    expect(githubFix(bob, ["read:org"])).toEqual({
      kind: "command",
      command: "gh auth refresh -h github.com -u bob -s read:org",
    });
  });
  test("githubFix joins scopes", () => {
    const fix = githubFix(bob, ["repo", "read:org", "workflow"]);
    expect(fix).toEqual({
      kind: "command",
      command: "gh auth refresh -h github.com -u bob -s repo,read:org,workflow",
    });
  });
  test("giteaFix", () => {
    expect(giteaFix(work)).toEqual({
      kind: "new-token",
      settingsUrl: "https://git.example:3000/user/settings/applications",
      scopes: ["write:repository", "write:issue", "read:user", "read:organization"],
      commands: [
        "tea login delete work",
        "tea login add --name work --url https://git.example:3000 --token <new token>",
      ],
    });
  });
  test("new-token scopes are a copy", () => {
    const fix = giteaFix(work);
    if (fix.kind !== "new-token") throw new Error("fixture");
    expect(fix.scopes).toEqual(GITEA_SCOPES);
    expect(fix.scopes).not.toBe(GITEA_SCOPES);
    expect(giteaFix(work)).not.toBe(fix);
  });
  test("new-token instructions keep a path prefix", () => {
    const p = giteaAccount({ name: "w", url: "https://h/gitea", user: "d", token: "" });
    if (p === undefined) throw new Error("fixture");
    const fix = giteaFix(p);
    expect(fix.kind === "new-token" && fix.settingsUrl).toBe(
      "https://h/gitea/user/settings/applications",
    );
  });
});
