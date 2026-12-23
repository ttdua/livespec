import { describe, expect, test } from "bun:test";
import type { CredentialStore } from "@earendil-works/pi-ai";

const apiKey = (key: string) => ({ type: "api_key", key }) as const;

/** Behaviour every API-key `CredentialStore` of the orchestrator shares. */
export function credentialStoreContract(name: string, make: () => Promise<CredentialStore>): void {
  describe(`${name} credential store contract`, () => {
    test("modify stores a key that read returns", async () => {
      const store = await make();
      await store.modify("acme", async () => apiKey("k1"));
      expect(await store.read("acme")).toEqual(apiKey("k1"));
      expect(await store.read("other")).toBeUndefined();
    });

    test("modify sees the current credential and undefined leaves it unchanged", async () => {
      const store = await make();
      await store.modify("acme", async () => apiKey("k1"));
      let seen: unknown;
      const after = await store.modify("acme", async (current) => {
        seen = current;
        return undefined;
      });
      expect(seen).toEqual(apiKey("k1"));
      expect(after).toEqual(apiKey("k1"));
    });

    test("list returns provider ids and types without keys", async () => {
      const store = await make();
      await store.modify("acme", async () => apiKey("secret-1"));
      const listed = await store.list();
      expect(listed).toEqual([{ providerId: "acme", type: "api_key" }]);
      expect(JSON.stringify(listed)).not.toContain("secret-1");
    });

    test("delete clears a key and ignores a missing one", async () => {
      const store = await make();
      await store.modify("acme", async () => apiKey("k1"));
      await store.delete("acme");
      await store.delete("missing");
      expect(await store.read("acme")).toBeUndefined();
      expect(await store.list()).toEqual([]);
    });

    test("concurrent modify for different providers keeps both keys", async () => {
      const store = await make();
      await Promise.all([
        store.modify("a", async () => apiKey("ka")),
        store.modify("b", async () => apiKey("kb")),
        store.modify("c", async () => apiKey("kc")),
      ]);
      expect((await store.list()).map((c) => c.providerId).toSorted()).toEqual(["a", "b", "c"]);
    });

    test("an oauth credential is rejected", async () => {
      const store = await make();
      const oauth = { type: "oauth", access: "a", refresh: "r", expires: 1 } as const;
      await expect(store.modify("acme", async () => oauth)).rejects.toThrow();
      expect(await store.read("acme")).toBeUndefined();
    });
  });
}
