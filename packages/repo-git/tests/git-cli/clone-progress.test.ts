import { describe, expect, test } from "bun:test";
import type { CloneProgress } from "@livespec/contracts";
import { createProgressParser } from "../../src/git-cli/clone-progress.ts";

function parse(...chunks: string[]): CloneProgress[] {
  const reports: CloneProgress[] = [];
  const parser = createProgressParser((p) => reports.push(p));
  for (const chunk of chunks) parser.push(chunk);
  return reports;
}

describe("createProgressParser", () => {
  test("parses carriage-return separated lines", () => {
    expect(
      parse("Receiving objects:  45% (9/20)\rReceiving objects: 100% (20/20), done.\n"),
    ).toEqual([
      { phase: "receiving", percent: 45 },
      { phase: "receiving", percent: 100 },
    ]);
  });

  test("handles a chunk that splits a line", () => {
    expect(parse("Receiving objects:  45% (9/20)\rReceiving obj", "ects: 100% (20/20)\r")).toEqual([
      { phase: "receiving", percent: 45 },
      { phase: "receiving", percent: 100 },
    ]);
  });

  test("does not report an unfinished fragment", () => {
    expect(parse("Receiving objects:  45% (9/20)\rReceiving obj")).toEqual([
      { phase: "receiving", percent: 45 },
    ]);
  });

  test("strips the remote prefix and maps phases", () => {
    expect(
      parse(
        "remote: Counting objects:  10% (1/10)\n",
        "remote: Compressing objects:  50% (5/10)\n",
        "Resolving deltas:  30% (3/10)\n",
      ),
    ).toEqual([
      { phase: "counting", percent: 10 },
      { phase: "counting", percent: 50 },
      { phase: "resolving", percent: 30 },
    ]);
  });

  test("ignores lines without a percent and unknown lines", () => {
    expect(
      parse(
        "remote: Enumerating objects: 20, done.\n",
        "Updating files:  50% (1/2)\n",
        "Cloning into 'x'...\n",
        "fatal: oops\n",
      ),
    ).toEqual([]);
  });

  test("emits only on change", () => {
    expect(
      parse("Receiving objects:  5%\rReceiving objects:  5%\rReceiving objects:  6%\n"),
    ).toEqual([
      { phase: "receiving", percent: 5 },
      { phase: "receiving", percent: 6 },
    ]);
  });

  test("suppresses a report that lowers the percent inside its phase", () => {
    expect(parse("Counting objects: 100% (4/4)\n", "Compressing objects:   0% (0/4)\n")).toEqual([
      { phase: "counting", percent: 100 },
    ]);
  });

  test("handles CRLF", () => {
    expect(parse("Receiving objects: 10%\r\nReceiving objects: 20%\r\n")).toEqual([
      { phase: "receiving", percent: 10 },
      { phase: "receiving", percent: 20 },
    ]);
  });
});
