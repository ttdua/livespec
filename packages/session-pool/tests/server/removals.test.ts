import { expect, test } from "bun:test";
import { createRemovals } from "../../src/server/removals.ts";
import { recordingLogger } from "../testing/testbed.ts";

test("a removal that rejects is logged by the error name only", async () => {
  const logger = recordingLogger();
  const removals = createRemovals(logger);
  removals.track(Promise.reject(new TypeError("/secret/path")));
  await removals.idle();
  expect(logger.logs).toEqual([
    { level: "warn", msg: "session scratch removal failed", fields: { error: "TypeError" } },
  ]);
});
