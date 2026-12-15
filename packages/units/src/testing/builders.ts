import { idOf, type DocId } from "@livespec/contracts";
import type { UnitContract } from "../domain/unit.ts";

export const REQ_A: DocId = idOf("doc", "req-a");
export const REQ_B: DocId = idOf("doc", "req-b");

/** Requirements known to the change's spec, with their scenario names. */
export const knownSpec = (): ReadonlyMap<DocId, readonly string[]> =>
  new Map([
    [REQ_A, ["ok", "expired"]],
    [REQ_B, ["empty"]],
  ]);

export const contractOf = (patch: Partial<UnitContract> = {}): UnitContract => ({
  covers: [REQ_A],
  scenarios: [{ requirementId: REQ_A, name: "ok" }],
  files: ["src/a.ts"],
  depends: [],
  verify: "bun test src/a.test.ts",
  ...patch,
});

export const rawUnit = (
  name: string,
  patch: Record<string, unknown> = {},
): Record<string, unknown> => ({
  name,
  difficulty: "low",
  covers: [REQ_A],
  scenarios: [{ requirementId: REQ_A, name: "ok" }],
  files: ["src/a.ts"],
  depends: [],
  verify: "bun test src/a.test.ts",
  ...patch,
});
