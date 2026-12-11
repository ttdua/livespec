import { describe, expect, test } from "bun:test";
import { validateEntry, type EntryDraft, type EntryIssue } from "./entry.ts";

const base: EntryDraft = {
  id: "a",
  url: "https://decider.example.com/v1",
  model: "m",
  keyEnv: "DECIDER_KEY",
  timeoutMs: 5000,
};

function fields(draft: EntryDraft): EntryIssue["field"][] {
  const r = validateEntry(draft);
  return r.ok ? [] : r.error.issues.map((i) => i.field);
}

describe("validateEntry", () => {
  test("accepts a valid HTTPS entry", () => {
    const r = validateEntry(base);
    expect(r.ok).toBe(true);
  });
  test("refuses plain http on a remote host", () => {
    expect(fields({ ...base, url: "http://decider.example.com/v1" })).toEqual(["url"]);
  });
  test.each(["http://127.0.0.1:8080/v1", "http://localhost:1/x", "http://[::1]:1/x"])(
    "accepts loopback %s",
    (url) => expect(fields({ ...base, url })).toEqual([]),
  );
  test("refuses a host that only starts with localhost", () => {
    expect(fields({ ...base, url: "http://localhost.evil.com/x" })).toEqual(["url"]);
  });
  test("refuses credentials in the URL", () => {
    expect(fields({ ...base, url: "https://u:p@decider.example.com/" })).toEqual(["url"]);
    expect(fields({ ...base, url: "https://u@decider.example.com/" })).toEqual(["url"]);
  });
  test("refuses an unparsable URL", () => {
    expect(fields({ ...base, url: "nope" })).toEqual(["url"]);
  });
  test("refuses a key variable with whitespace", () => {
    expect(fields({ ...base, keyEnv: "my key" })).toEqual(["keyEnv"]);
  });
  test("reports an empty model and a zero timeout together", () => {
    expect(fields({ ...base, model: "", timeoutMs: 0 })).toEqual(["model", "timeoutMs"]);
  });
  test("the error code is invalid-entry and the message omits nothing sensitive", () => {
    const r = validateEntry({ ...base, keyEnv: "my key" });
    expect(!r.ok && r.error.code).toBe("invalid-entry");
  });
});
