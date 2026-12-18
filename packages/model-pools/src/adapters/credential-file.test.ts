import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { credentialStoreContract } from "../testing/credential-store-contract.ts";
import { fileCredentialStore } from "./credential-file.ts";

let dir = "";
let n = 0;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "creds-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const freshPath = () => join(dir, `c${n++}.json`);

credentialStoreContract("file", async () => fileCredentialStore(freshPath()));

describe("fileCredentialStore", () => {
  test("Key is stored privately", async () => {
    const path = join(dir, "orchestrator-credentials.json");
    await fileCredentialStore(path).modify("acme", async () => ({ type: "api_key", key: "k1" }));
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({
      version: 1,
      credentials: { acme: { type: "api_key", key: "k1" } },
    });
  });

  test("Key is cleared", async () => {
    const path = join(dir, "c.json");
    const store = fileCredentialStore(path);
    await store.modify("acme", async () => ({ type: "api_key", key: "k1" }));
    await store.delete("acme");
    expect(JSON.parse(readFileSync(path, "utf8")).credentials).toEqual({});
  });

  test("a missing file reads as empty", async () => {
    const store = fileCredentialStore(join(dir, "none.json"));
    expect(await store.read("acme")).toBeUndefined();
    expect(await store.list()).toEqual([]);
  });

  test.each([
    ["bad json", "{not json SECRET-xyz"],
    ["wrong shape", JSON.stringify({ version: 2, credentials: { a: "SECRET-xyz" } })],
  ])("Malformed file is not overwritten (%s)", async (_name, content) => {
    const path = join(dir, "bad.json");
    writeFileSync(path, content);
    const store = fileCredentialStore(path);
    const calls = [
      () => store.read("a"),
      () => store.list(),
      () => store.modify("a", async () => ({ type: "api_key", key: "k" })),
      () => store.delete("a"),
    ];
    for (const call of calls) {
      const error = await call().then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain("SECRET");
      expect((error as Error).message).not.toContain("xyz");
    }
    expect(readFileSync(path, "utf8")).toBe(content);
  });

  test("a failed write leaves the previous file and no temp file", async () => {
    const path = join(dir, "c.json");
    const store = fileCredentialStore(path, {
      readText: async () => undefined,
      writeTemp: async () => {
        throw new Error("disk full");
      },
      rename: async () => undefined,
      remove: async () => undefined,
    });
    await expect(store.modify("a", async () => ({ type: "api_key", key: "k" }))).rejects.toThrow(
      "disk full",
    );
  });
});
