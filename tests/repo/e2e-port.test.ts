import { expect, test } from "bun:test";
import { ROOT } from "./helpers";
import { e2ePort } from "../e2e/support/port.ts";

test("the default port is 4399 when LIVESPEC_E2E_PORT is unset or blank", () => {
  expect(e2ePort({})).toBe(4399);
  expect(e2ePort({ LIVESPEC_E2E_PORT: "  " })).toBe(4399);
});

test("LIVESPEC_E2E_PORT overrides the port, with surrounding whitespace trimmed", () => {
  expect(e2ePort({ LIVESPEC_E2E_PORT: "4500" })).toBe(4500);
  expect(e2ePort({ LIVESPEC_E2E_PORT: " 4500 " })).toBe(4500);
});

test("LIVESPEC_E2E_PORT rejects anything that is not an integer from 1 to 65535", () => {
  for (const raw of ["abc", "45.5", "4500x", "0x10", "0", "70000"]) {
    expect(() => e2ePort({ LIVESPEC_E2E_PORT: raw })).toThrow(
      `LIVESPEC_E2E_PORT must be an integer between 1 and 65535, got "${raw}"`,
    );
  }
});

test("Playwright tests do not hardcode the app origin", async () => {
  const hits: string[] = [];
  for await (const file of new Bun.Glob("tests/e2e/**/*.ts").scan({ cwd: ROOT })) {
    if ((await Bun.file(`${ROOT}/${file}`).text()).includes("127.0.0.1:4399")) hits.push(file);
  }
  expect(hits).toEqual([]);
});
