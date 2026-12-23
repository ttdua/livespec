import { describe, expect, test } from "bun:test";
import { parseId } from "../../src/kernel/ids.ts";
import type { IdGenerator } from "../../src/ports/id-generator/port.ts";

export type IdGeneratorSubject = { ids: IdGenerator };

/** Behaviour every `IdGenerator` must satisfy; run against each adapter and fake. */
export function describeIdGeneratorContract(
  label: string,
  setup: () => IdGeneratorSubject | Promise<IdGeneratorSubject>,
) {
  describe(`IdGenerator contract: ${label}`, () => {
    test("ids are unique and valid", async () => {
      const { ids } = await setup();
      const generated = Array.from({ length: 1000 }, () => ids.next("change"));
      expect(new Set(generated).size).toBe(1000);
      for (const id of generated) {
        expect(parseId("change", id).ok).toBe(true);
      }
    });
  });
}
