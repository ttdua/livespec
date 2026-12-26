import { describe, expect, spyOn, test } from "bun:test";
import { killProcess } from "../../src/adapters/sdk-probe-stdio.ts";
import { recordingLogger } from "../server/test-support.ts";

describe("killProcess", () => {
  test("Process already gone", async () => {
    const child = Bun.spawn([process.execPath, "-e", ""]);
    await child.exited;
    const logger = recordingLogger();
    killProcess(child.pid, "docs", logger);
    expect(logger.logs).toEqual([]);
  });

  test("Kill refused", () => {
    const spy = spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("x"), { code: "EPERM" });
    });
    try {
      const logger = recordingLogger();
      killProcess(4242, "docs", logger);
      expect(logger.logs).toEqual([
        {
          level: "warn",
          msg: "mcp probe process not killed",
          fields: { server: "docs", code: "EPERM" },
        },
      ]);
    } finally {
      spy.mockRestore();
    }
  });
});
