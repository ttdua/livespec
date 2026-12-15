import { expect, test } from "bun:test";
import { escapeMarkup } from "../../../apps/web/src/lib/features/notifications/domain.ts";

test("escapes ampersand and angle brackets", () => {
  expect(escapeMarkup("a <b> & c")).toBe("a &lt;b&gt; &amp; c");
});
