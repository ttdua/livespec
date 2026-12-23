import { describe, expect, test } from "bun:test";
import { credentialStoreContract } from "../testing/credential-store-contract.ts";
import { inMemoryCredentialStore } from "./credentials.ts";

credentialStoreContract("in-memory", async () => inMemoryCredentialStore());

describe("inMemoryCredentialStore", () => {
  test("seeds api keys from the initial record", async () => {
    const store = inMemoryCredentialStore({ acme: "k1" });
    expect(await store.read("acme")).toEqual({ type: "api_key", key: "k1" });
  });
});
