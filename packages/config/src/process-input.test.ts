import { expect, test } from "bun:test";
import { homedir } from "node:os";
import { readProcessInput } from "./process-input.ts";

test("readProcessInput drops the runtime and script and reports the home directory", () => {
  const input = readProcessInput();
  expect(input.argv).toEqual(process.argv.slice(2));
  expect(input.home).toBe(homedir());
  expect(input.platform).toBe(process.platform);
});
