import { describe, expect, test } from "bun:test";
import { noopLogger } from "@livespec/contracts/fakes";
import type { LogFields, Logger } from "@livespec/contracts";
import { InMemoryKeychain } from "../fakes/keychain.ts";
import { describeSecretSourceContract } from "../testing/index.ts";
import { envThenKeychain } from "../../src/adapters/env-then-keychain.ts";

type Recorded = { level: string; msg: string; fields?: LogFields };
function recordingLogger(): Logger & { logs: Recorded[] } {
  const logs: Recorded[] = [];
  const at =
    (level: string) =>
    (msg: string, fields?: LogFields): void => {
      logs.push({ level, msg, ...(fields === undefined ? {} : { fields }) });
    };
  const logger: Logger & { logs: Recorded[] } = {
    ...noopLogger,
    logs,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}

describeSecretSourceContract("envThenKeychain", (v) =>
  envThenKeychain({ env: v, keychain: new InMemoryKeychain(), logger: noopLogger }),
);

describe("envThenKeychain", () => {
  test("Environment wins", async () => {
    const source = envThenKeychain({
      env: { DOCS_TOKEN: "env-value" },
      keychain: new InMemoryKeychain({ "livespec/DOCS_TOKEN": "keychain-value" }),
      logger: noopLogger,
    });
    expect(await source.get("DOCS_TOKEN")).toEqual({ value: "env-value", origin: "environment" });
  });

  test("Keychain fallback", async () => {
    const source = envThenKeychain({
      env: {},
      keychain: new InMemoryKeychain({ "livespec/DOCS_TOKEN": "keychain-value" }),
      logger: noopLogger,
    });
    expect(await source.get("DOCS_TOKEN")).toEqual({ value: "keychain-value", origin: "keychain" });
  });

  test("an empty environment value falls back to the keychain", async () => {
    const source = envThenKeychain({
      env: { DOCS_TOKEN: "" },
      keychain: new InMemoryKeychain({ "livespec/DOCS_TOKEN": "keychain-value" }),
      logger: noopLogger,
    });
    expect(await source.get("DOCS_TOKEN")).toEqual({ value: "keychain-value", origin: "keychain" });
  });

  test("Locked keychain is missing", async () => {
    const logger = recordingLogger();
    const source = envThenKeychain({
      env: {},
      keychain: new InMemoryKeychain({ "livespec/DOCS_TOKEN": "keychain-value" }, { throws: true }),
      logger,
    });
    expect(await source.get("DOCS_TOKEN")).toBeUndefined();
    expect(logger.logs).toHaveLength(1);
    const [entry] = logger.logs;
    expect(entry?.level).toBe("warn");
    const text = JSON.stringify(entry);
    expect(text).toContain("DOCS_TOKEN");
    expect(text).not.toContain("keychain-value");
  });

  test("Locked keychain warns once per variable", async () => {
    const logger = recordingLogger();
    const source = envThenKeychain({
      env: {},
      keychain: new InMemoryKeychain({}, { throws: true }),
      logger,
    });
    for (let i = 0; i < 3; i++) await source.get("DOCS_TOKEN");
    await source.get("API_KEY");
    expect(logger.logs.filter((l) => l.level === "warn").map((l) => l.fields)).toEqual([
      { variable: "DOCS_TOKEN" },
      { variable: "API_KEY" },
    ]);
  });
});
