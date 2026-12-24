import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { hasUrlToken, strayEmails } from "../support/cassette.ts";

const DIR = new URL("../fixtures/gitea/", import.meta.url).pathname;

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
    test(`${file} has no authorization key, URL token or personal e-mail`, async () => {
      const text = await Bun.file(`${DIR}${file}`).text();
      expect(text).not.toMatch(/"authorization"\s*:/i);
      expect(hasUrlToken(text)).toBe(false);
      expect(strayEmails(text)).toEqual([]);
    });
  }
});
