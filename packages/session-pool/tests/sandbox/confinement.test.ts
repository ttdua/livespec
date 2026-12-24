import { describe, expect, test } from "bun:test";
import type { SessionConfinement } from "@livespec/contracts";
import { isLockingConfinement, temporaryFolderObjection } from "../../src/sandbox/confinement.ts";

const SCRATCH = "/u/x/projects/.livespec/i/s";
const VALID: SessionConfinement = {
  lockedPaths: ["/u/x/projects"],
  scratch: SCRATCH,
  tmp: `${SCRATCH}/tmp`,
  writablePaths: [],
  writableFiles: [],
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
  ["a writable folder below a locked path", { writablePaths: ["/u/x/projects/a/target"] }, true],
  ["a writable file below a locked path", { writableFiles: ["/u/x/projects/a/lock"] }, true],
  ["a writable folder equal to a locked path", { writablePaths: ["/u/x/projects"] }, false],
  ["a writable folder above a locked path", { writablePaths: ["/u/x"] }, false],
  ["a relative writable folder", { writablePaths: ["target"] }, false],
  ["a writable folder holding ..", { writablePaths: ["/u/x/projects/a/../target"] }, false],
  ["a writable file equal to a locked path", { writableFiles: ["/u/x/projects"] }, false],
  ["a writable file above a locked path", { writableFiles: ["/u"] }, false],
  ["a relative writable file", { writableFiles: ["lock"] }, false],
  ["a writable file holding ..", { writableFiles: ["/u/x/a/../lock"] }, false],
];

describe("isLockingConfinement", () => {
  test.each(cases)("%s", (_, over, expected) => {
    expect(isLockingConfinement({ ...VALID, ...over })).toBe(expected);
  });
});

const OBJECTION = "the projects lie in a temporary folder";

const locations: readonly ["darwin" | "linux", string, string | undefined][] = [
  ["darwin", "/tmp/projects", OBJECTION],
  ["darwin", "/private/tmp/projects", OBJECTION],
  ["darwin", "/private/var/folders/x/projects", OBJECTION],
  ["darwin", "/var/folders/x/projects", OBJECTION],
  ["darwin", "/u/x/projects", undefined],
  ["linux", "/tmp/projects", OBJECTION],
  ["linux", "/private/tmp/projects", OBJECTION],
  ["linux", "/u/x/projects", undefined],
  ["linux", "/var/folders/x", undefined],
];

describe("temporaryFolderObjection", () => {
  test.each(locations)("on %s for %s", (platform, locked, expected) => {
    const confinement = { ...VALID, lockedPaths: ["/u/x/data", locked] };
    expect(temporaryFolderObjection(confinement, platform)).toBe(expected);
  });
});
