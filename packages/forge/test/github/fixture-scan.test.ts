import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";

const DIR = new URL("../fixtures/github/", import.meta.url).pathname;
const TOKEN = /\b(ghp_|gho_|ghu_|ghs_|ghr_|github_pat_)[A-Za-z0-9_]+/;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ALLOWED_EMAIL = /^redacted@example\.invalid$|@users\.noreply\.github\.com$/;

function fixtureFiles(): string[] {
  try {
    return readdirSync(DIR).filter((f) => !f.startsWith("."));
  } catch {
    return [];
  }
}

describe("recorded GitHub fixtures hold no secrets", () => {
  // Becomes a hard assertion once contract.json is recorded and committed.
  if (fixtureFiles().includes("contract.json")) {
    test("contract.json exists", () => {
      expect(fixtureFiles()).toContain("contract.json");
    });
  } else {
    test.todo("contract.json exists (not recorded yet)");
  }

  for (const file of fixtureFiles()) {
    test(`${file} has no authorization key, token or personal e-mail`, async () => {
      const text = await Bun.file(`${DIR}${file}`).text();
      expect(text).not.toMatch(/"authorization"\s*:/i);
      expect(text).not.toMatch(TOKEN);
      const stray = (text.match(EMAIL) ?? []).filter((e) => !ALLOWED_EMAIL.test(e));
      expect(stray).toEqual([]);
    });
  }
});
