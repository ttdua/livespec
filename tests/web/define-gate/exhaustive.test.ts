import { expect, test } from "bun:test";
import { assertNever } from "../../../apps/web/src/lib/features/define-gate/domain/exhaustive.ts";

test("an unhandled case is reported without its content", () => {
  const unknown = JSON.parse('{"kind":"note","content":{"text":"secret spec text"}}');
  expect(() => Reflect.apply(assertNever, undefined, [unknown])).toThrow(/^unhandled case$/);
});
