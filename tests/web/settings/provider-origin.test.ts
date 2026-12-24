import { expect, test } from "bun:test";
import { originChanged } from "../../../apps/web/src/lib/features/settings/domain/provider-origin.ts";

const STORED = "https://gw.example.com/v1";

test.each([
  "https://other.example.com/v1",
  "https://gw.example.com:8443/v1",
  "http://gw.example.com/v1",
])("another origin is a change: %s", (typed) => {
  expect(originChanged(STORED, typed)).toBe(true);
});

test.each(["https://gw.example.com/v2", "https://gw.example.com/v1/", "https://GW.Example.com/v1"])(
  "the same origin is not a change: %s",
  (typed) => {
    expect(originChanged(STORED, typed)).toBe(false);
  },
);

test("a value that is not a URL asks nothing", () => {
  expect(originChanged(STORED, "gw.example.com")).toBe(false);
});

test.each(["localhost:11434/v1", "gw.example.com:443/v1"])(
  "a host and port without a scheme asks nothing: %s",
  (typed) => {
    expect(originChanged(STORED, typed)).toBe(false);
  },
);
