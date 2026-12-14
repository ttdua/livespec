import { describe, expect, test } from "bun:test";
import { describeSecretSourceContract } from "../testing/index.ts";
import { InMemorySecretSource } from "./secret-source.ts";

describeSecretSourceContract("InMemorySecretSource", (v) => new InMemorySecretSource(v));

describe("In-memory source with a given origin", () => {
  test("a string defaults to environment, an object carries its origin", async () => {
    const s = new InMemorySecretSource({
      DOCS_TOKEN: { value: "t", origin: "keychain" },
      API_KEY: "k",
    });
    expect(await s.get("DOCS_TOKEN")).toEqual({ value: "t", origin: "keychain" });
    expect(await s.get("API_KEY")).toEqual({ value: "k", origin: "environment" });
  });
});
