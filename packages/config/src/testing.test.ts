import { expect, test } from "bun:test";
import { testAppConfig } from "./testing.ts";

test("testAppConfig applies overrides over the defaults and freezes", () => {
  const config = testAppConfig({ server: { port: 4000 } });
  expect(config.server.port).toBe(4000);
  expect(config.server.open).toBe(true);
  expect(config.dataDir).toBe("/tmp/livespec-test");
  expect(config.log.level).toBe("info");
  expect(Object.isFrozen(config)).toBe(true);
  expect(Object.isFrozen(config.server)).toBe(true);
});
