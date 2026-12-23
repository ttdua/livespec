import { describe, expect, spyOn, test } from "bun:test";
import { tmpdir } from "node:os";
import { bunSpawner } from "../../src/acp/process.ts";

describe("bunSpawner", () => {
  test("kill after the process exited sends no signal to its group", async () => {
    const proc = bunSpawner.spawn({
      command: process.execPath,
      args: ["-e", "0"],
      cwd: tmpdir(),
      env: {},
    });
    await proc.exited;
    const spy = spyOn(process, "kill");
    try {
      await proc.kill();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
