import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { hasUrlToken, strayEmails } from "../support/cassette.ts";

const DIR = new URL("../fixtures/github/", import.meta.url).pathname;
const TOKEN = /\b(ghp_|gho_|ghu_|ghs_|ghr_|github_pat_)[A-Za-z0-9_]+/;

function fixtureFiles(): string[] {
  try {
    return readdirSync(DIR).filter((f) => !f.startsWith("."));
  } catch {
    return [];
  }
}

describe("recorded GitHub fixtures hold no secrets", () => {
  test("contract.json exists", () => {
    expect(fixtureFiles()).toContain("contract.json");
  });

  for (const file of fixtureFiles()) {
    test(`${file} has no authorization key, token or personal e-mail`, async () => {
      const text = await Bun.file(`${DIR}${file}`).text();
      expect(text).not.toMatch(/"authorization"\s*:/i);
      expect(TOKEN.test(text)).toBe(false);
      expect(hasUrlToken(text)).toBe(false);
      expect(strayEmails(text)).toEqual([]);
    });
  }
});
