import { describe, expect, test } from "bun:test";
import { FakeGhCli, FakeTeaLogins } from "../testing.ts";
import { createAccountDirectory } from "../../src/services/account-directory.ts";

function setup() {
  const gh = new FakeGhCli();
  const tea = new FakeTeaLogins();
  return { gh, tea, directory: createAccountDirectory({ gh, tea }) };
}

describe("account directory", () => {
  test("lists GitHub accounts then Gitea accounts", async () => {
    const { gh, tea, directory } = setup();
    gh.setAccounts([{ host: "github.com", user: "bob" }]);
    tea.set([{ name: "work", url: "https://git.example:3000", user: "dana", token: "t" }]);
    const list = await directory.list();
    expect(list.accounts.map((a) => a.ref)).toEqual([
      "github:github.com:bob",
      "gitea:git.example:3000:work",
    ]);
    expect(list.failures).toEqual([]);
  });

  test("Gitea logins without user or token are not offered", async () => {
    const { tea, directory } = setup();
    tea.set([
      { name: "nouser", url: "https://a.example", user: "", token: "t" },
      { name: "notoken", url: "https://b.example", user: "u", token: "" },
      { name: "badurl", url: "not a url", user: "u", token: "t" },
    ]);
    expect((await directory.list()).accounts).toEqual([]);
  });

  test("gh missing, tea logins still offered", async () => {
    const { gh, tea, directory } = setup();
    gh.failList("unavailable");
    tea.set([{ name: "work", url: "https://git.example", user: "dana", token: "t" }]);
    const list = await directory.list();
    expect(list.accounts.map((a) => a.teaLogin)).toEqual(["work"]);
    expect(list.failures.map((f) => [f.forge, f.error.code])).toEqual([["github", "unavailable"]]);
  });

  test("Gitea login URL userinfo is not stored", async () => {
    const { tea, directory } = setup();
    tea.set([{ name: "work", url: "https://u:p@git.example/", user: "dana", token: "t" }]);
    const list = await directory.list();
    expect(list.accounts.map((a) => a.baseUrl)).toEqual(["https://git.example"]);
    expect(JSON.stringify(list)).not.toContain("u:p");
  });

  test("no account carries a token", async () => {
    const { gh, tea, directory } = setup();
    gh.setAccounts([{ host: "github.com", user: "bob" }]);
    tea.set([{ name: "work", url: "https://git.example", user: "dana", token: "SECRET_TOKEN" }]);
    const list = await directory.list();
    expect(JSON.stringify(list)).not.toContain("SECRET_TOKEN");
    for (const a of list.accounts) expect("token" in a).toBe(false);
  });
});
