import { defined } from "../support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { githubAccount, giteaAccount, type Connection } from "../../src/domain/account.ts";
import { FakeGhCli, FakeTeaLogins } from "../testing.ts";
import { readToken } from "../../src/services/token-reader.ts";

const at = new Date("2026-12-07T00:00:00Z");
const gitea = (url = "https://git.example:3000", user = "dana"): Connection => ({
  ...defined(giteaAccount({ name: "work", url, user, token: "" })),
  connectedAt: at,
});

describe("token reader", () => {
  test("GitHub reads the token for host and user", async () => {
    const gh = new FakeGhCli();
    gh.setToken("github.com", "bob", "tok-bob");
    const r = await readToken(
      { gh, tea: new FakeTeaLogins() },
      {
        ...githubAccount({ host: "github.com", user: "bob" }),
        connectedAt: at,
      },
    );
    expect(r.ok && r.value).toBe("tok-bob");
    expect(gh.calls).toEqual([["readToken", "github.com", "bob"]]);
  });

  test("Gitea token from the tea login", async () => {
    const tea = new FakeTeaLogins();
    tea.set([{ name: "work", url: "https://git.example:3000/", user: "dana", token: "tok-dana" }]);
    const r = await readToken({ gh: new FakeGhCli(), tea }, gitea());
    expect(r.ok && r.value).toBe("tok-dana");
  });

  test("tea login removed", async () => {
    const r = await readToken({ gh: new FakeGhCli(), tea: new FakeTeaLogins() }, gitea());
    expect(!r.ok && r.error.code).toBe("not-found");
  });

  test("tea login re-added for another account", async () => {
    const tea = new FakeTeaLogins();
    tea.set([{ name: "work", url: "https://other.example", user: "dana", token: "x" }]);
    const d = { gh: new FakeGhCli(), tea };
    const otherUrl = await readToken(d, gitea());
    expect(!otherUrl.ok && otherUrl.error.code).toBe("not-found");
    tea.set([{ name: "work", url: "https://git.example:3000", user: "eve", token: "x" }]);
    const otherUser = await readToken(d, gitea());
    expect(!otherUser.ok && otherUser.error.code).toBe("not-found");
  });

  test("tea login without a token", async () => {
    const tea = new FakeTeaLogins();
    tea.set([{ name: "work", url: "https://git.example:3000", user: "dana", token: "" }]);
    const r = await readToken({ gh: new FakeGhCli(), tea }, gitea());
    expect(!r.ok && r.error.code).toBe("unauthorized");
  });
});
