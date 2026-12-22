import { describe, expect, test } from "bun:test";
import { githubAccount, giteaAccount, hostOf } from "../../src/domain/account.ts";

describe("account", () => {
  test("github ref", () => {
    const a = githubAccount({ host: "github.com", user: "bob" });
    expect(a.ref).toBe("github:github.com:bob");
    expect(a.forge).toBe("github");
    expect("baseUrl" in a).toBe(false);
  });
  test("gitea account has no token", () => {
    const a = giteaAccount({
      name: "work",
      url: "https://git.example:3000",
      user: "dana",
      token: "t",
    });
    expect(a?.ref).toBe("gitea:git.example:3000:work");
    expect(a?.host).toBe("git.example:3000");
    expect(a?.baseUrl).toBe("https://git.example:3000");
    expect(a?.teaLogin).toBe("work");
    expect(a !== undefined && "token" in a).toBe(false);
  });
  test("gitea base url keeps a path prefix", () => {
    const a = giteaAccount({ name: "w", url: "https://h/gitea/", user: "d", token: "" });
    expect(a?.baseUrl).toBe("https://h/gitea");
    expect(a?.host).toBe("h");
  });
  test("gitea base url drops userinfo, query and hash", () => {
    const a = giteaAccount({
      name: "w",
      url: "https://u:p@git.example/?x=1#h",
      user: "d",
      token: "",
    });
    expect(a?.baseUrl).toBe("https://git.example");
    expect(a?.host).toBe("git.example");
    expect(JSON.stringify(a)).not.toContain("u:p");
  });
  test("non-http scheme gives undefined", () => {
    expect(giteaAccount({ name: "w", url: "ftp://h", user: "d", token: "" })).toBeUndefined();
  });
  test("invalid url gives undefined", () => {
    expect(giteaAccount({ name: "w", url: "nope", user: "d", token: "" })).toBeUndefined();
    expect(hostOf("nope")).toBeUndefined();
  });
});
