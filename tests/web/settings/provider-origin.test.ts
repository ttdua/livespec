import { expect, test } from "bun:test";
import {
  originChanged,
  originToConfirm,
} from "../../../apps/web/src/lib/features/settings/domain/provider-origin.ts";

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

const keyed = { baseUrl: STORED, hasKey: true };

test("New host asks about the key, naming the new origin", () => {
  expect(originToConfirm(keyed, "https://other.example.com/v1", null)).toBe(
    "https://other.example.com",
  );
});

test("Weaker scheme asks too", () => {
  expect(originToConfirm(keyed, "http://gw.example.com/v1", null)).toBe("http://gw.example.com");
});

test("nothing is asked for the same origin, without a key or without a stored URL", () => {
  expect(originToConfirm(keyed, "https://gw.example.com/v2", null)).toBeNull();
  expect(
    originToConfirm({ ...keyed, hasKey: false }, "https://other.example.com", null),
  ).toBeNull();
  expect(originToConfirm(undefined, "https://other.example.com", null)).toBeNull();
});

test("a kept key is confirmed for that origin only", () => {
  const kept = "https://other.example.com";
  expect(originToConfirm(keyed, "https://other.example.com/v1", kept)).toBeNull();
  expect(originToConfirm(keyed, "https://third.example.com/v1", kept)).toBe(
    "https://third.example.com",
  );
});
