import { describe, expect, test } from "bun:test";
import type { SecretSource } from "../../src/ports.ts";

/** Behaviour every `SecretSource` must satisfy; run against each adapter and fake. */
export function describeSecretSourceContract(
  label: string,
  make: (values: Record<string, string>) => SecretSource,
): void {
  describe(`Secret sources behave alike: ${label}`, () => {
    test("a known name returns its value", async () => {
      const found = await make({ DOCS_TOKEN: "v1" }).get("DOCS_TOKEN");
      expect(found?.value).toBe("v1");
      expect(found?.origin === "environment" || found?.origin === "keychain").toBe(true);
    });

    test("an unknown name returns undefined", async () => {
      expect(await make({ DOCS_TOKEN: "v1" }).get("OTHER")).toBeUndefined();
    });

    test("an empty string counts as missing", async () => {
      expect(await make({ DOCS_TOKEN: "" }).get("DOCS_TOKEN")).toBeUndefined();
    });
  });
}
