import { expect, test } from "bun:test";
import { markerLine } from "./marker.ts";

test("markerLine", () => {
  expect(markerLine({ user: "bob" })).toBe("🤖 Written by the livespec agent on behalf of @bob.");
});
