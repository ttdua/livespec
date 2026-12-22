import { describe, expect, test } from "bun:test";
import { RemoteRegistry } from "../../../../src/ports/git/parts/remotes.ts";

const AUTH = { username: "u", token: "t" };

function registry() {
  const r = new RemoteRegistry<string>();
  r.add("mem://secured", "secured-repo", AUTH);
  r.add("mem://open", "open-repo");
  return r;
}

const codeOf = (result: { ok: boolean; error?: { code: string } }) =>
  result.ok ? "ok" : result.error?.code;

describe("RemoteRegistry", () => {
  test("unknown URL is not found", () => {
    expect(codeOf(registry().check("mem://nope", AUTH))).toBe("not-found");
  });

  test("wrong or missing token is unauthorized", () => {
    const r = registry();
    expect(codeOf(r.check("mem://secured", { username: "u", token: "x" }))).toBe("unauthorized");
    expect(codeOf(r.check("mem://secured", { username: "x", token: "t" }))).toBe("unauthorized");
    expect(codeOf(r.check("mem://secured"))).toBe("unauthorized");
  });

  test("remote without auth accepts any call", () => {
    const r = registry();
    const result = r.check("mem://open");
    expect(result.ok && result.value).toBe("open-repo");
    expect(codeOf(r.check("mem://open", AUTH))).toBe("ok");
  });

  test("correct token returns the repository", () => {
    const result = registry().check("mem://secured", AUTH);
    expect(result.ok && result.value).toBe("secured-repo");
  });
});
