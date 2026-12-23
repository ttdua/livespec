import { describe, expect, test } from "bun:test";
import type { SessionConfinement } from "@livespec/contracts";
import { isLockingConfinement } from "../../src/sandbox/confinement.ts";

const SCRATCH = "/u/x/projects/.livespec/i/s";
const VALID: SessionConfinement = {
  lockedPaths: ["/u/x/projects"],
  scratch: SCRATCH,
  tmp: `${SCRATCH}/tmp`,
};

const cases: readonly [string, Partial<SessionConfinement>, boolean][] = [
  ["a scratch folder inside a locked path", {}, true],
  ["tmp equal to the scratch folder", { tmp: SCRATCH }, true],
  ["no locked path", { lockedPaths: [] }, false],
  ["a relative locked path", { lockedPaths: ["u/x/projects"] }, false],
  ["a relative scratch folder", { scratch: "scratch", tmp: "scratch/tmp" }, false],
  ["a relative tmp", { tmp: "tmp" }, false],
  ["scratch equal to a locked path", { lockedPaths: ["/u/x", SCRATCH] }, false],
  ["scratch above a locked path", { lockedPaths: [`${SCRATCH}/data`] }, false],
  ["scratch at the root", { scratch: "/", tmp: "/" }, false],
  ["tmp outside the scratch folder", { tmp: "/u/x/tmp" }, false],
  ["tmp beside the scratch folder", { tmp: `${SCRATCH}-other` }, false],
  ["tmp leaving the scratch folder by ..", { tmp: `${SCRATCH}/../tmp` }, false],
  ["a locked path hidden by ..", { lockedPaths: [`/u/../${SCRATCH.slice(1)}`] }, false],
  ["a locked path with a trailing slash", { lockedPaths: [`${SCRATCH}/`] }, false],
  ["a scratch folder with a trailing slash", { scratch: `${SCRATCH}/` }, false],
  ["a tmp with a trailing slash", { tmp: `${SCRATCH}/tmp/` }, false],
];

describe("isLockingConfinement", () => {
  test.each(cases)("%s", (_, over, expected) => {
    expect(isLockingConfinement({ ...VALID, ...over })).toBe(expected);
  });
});
