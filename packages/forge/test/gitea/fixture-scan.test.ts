import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";

const DIR = new URL("../fixtures/gitea/", import.meta.url).pathname;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ALLOWED_EMAIL = /^redacted@example\.invalid$/;

function fixtureFiles(): string[] {
  try {
    return readdirSync(DIR).filter((f) => !f.startsWith("."));
  } catch {
    return [];
  }
}

describe("recorded Gitea fixtures hold no secrets", () => {
  test("contract.json exists", () => {
    expect(fixtureFiles()).toContain("contract.json");
  });

  for (const file of fixtureFiles()) {
    test(`${file} has no authorization key or personal e-mail`, async () => {
      const text = await Bun.file(`${DIR}${file}`).text();
      expect(text).not.toMatch(/"authorization"\s*:/i);
      const stray = (text.match(EMAIL) ?? []).filter((e) => !ALLOWED_EMAIL.test(e));
      expect(stray).toEqual([]);
    });
  }
});
