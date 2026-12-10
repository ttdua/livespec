import { describe, expect, test } from "bun:test";
import { parseRemoteCall } from "../../../apps/web/src/lib/server/composition/remote-call.ts";

const FILES = { "1124t3j": "src/routes/greeting.remote.ts" };
const FILE = "src/routes/greeting.remote.ts";

describe("parseRemoteCall", () => {
  test("identifies a known call and ignores extra segments", () => {
    expect(parseRemoteCall("/_app/remote/1124t3j/getGreeting", FILES)).toEqual({
      file: FILE,
      name: "getGreeting",
    });
    expect(parseRemoteCall("/_app/remote/1124t3j/getGreeting/SECRET/more", FILES)).toEqual({
      file: FILE,
      name: "getGreeting",
    });
  });

  test.each([
    ["not a remote path", "/other/1124t3j/getGreeting"],
    ["unknown hash", "/_app/remote/zzz/getGreeting"],
    ["prototype key as hash", "/_app/remote/__proto__/getGreeting"],
    ["missing name", "/_app/remote/1124t3j"],
    ["empty name", "/_app/remote/1124t3j/"],
    ["name too long", `/_app/remote/1124t3j/${"a".repeat(65)}`],
    ["name starting with a digit", "/_app/remote/1124t3j/1abc"],
    ["name with odd characters", "/_app/remote/1124t3j/get%20Greeting"],
    ["name with a dash", "/_app/remote/1124t3j/get-greeting"],
    ["name with a dot", "/_app/remote/1124t3j/a.b"],
  ])("%s gives undefined", (_label, path) => {
    expect(parseRemoteCall(path, FILES)).toBeUndefined();
  });

  test("a prototype key as name is just a name", () => {
    expect(parseRemoteCall("/_app/remote/1124t3j/__proto__", FILES)?.name).toBe("__proto__");
  });

  test("a name of 64 characters is accepted", () => {
    expect(parseRemoteCall(`/_app/remote/1124t3j/${"a".repeat(64)}`, FILES)).toBeDefined();
  });
});
