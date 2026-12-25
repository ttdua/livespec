import { describe, expect, test } from "bun:test";
import { bunEnvironmentProbe } from "../../../apps/web/src/lib/features/environment/server/bun-probe.ts";
import { environmentReport } from "../../../apps/web/src/lib/features/environment/server/environment.ts";
import type { EnvironmentProbe } from "../../../apps/web/src/lib/features/environment/server/probe.ts";

describe("environmentReport", () => {
  test("a current git is ok", () => {
    expect(environmentReport("git version 2.45.1", "darwin")).toEqual({
      git: { status: "ok", version: "2.45.1" },
    });
  });

  test("Git below the minimum", () => {
    const statusOf = (output: string) => environmentReport(output, "linux").git.status;
    expect(statusOf("git version 2.37.9")).toBe("too-old");
    expect(statusOf("git version 2.38.0")).toBe("ok");
  });

  test("a missing git on darwin offers brew", () => {
    expect(environmentReport(null, "darwin")).toEqual({
      git: { status: "missing", command: "brew install git" },
    });
  });

  test("a missing git on linux offers apt-get", () => {
    expect(environmentReport(null, "linux")).toEqual({
      git: { status: "missing", command: "sudo apt-get install git" },
    });
  });

  test("a missing git on win32 has no command", () => {
    expect(environmentReport(null, "win32")).toEqual({ git: { status: "missing" } });
  });

  test("an old git offers an upgrade", () => {
    expect(environmentReport("git version 2.25.1", "darwin")).toEqual({
      git: { status: "too-old", version: "2.25.1", command: "brew upgrade git" },
    });
  });

  test("unparseable output counts as missing", () => {
    expect(environmentReport("garbage", "win32")).toEqual({ git: { status: "missing" } });
  });
});

describe("environment probe", () => {
  test("No agent probes: a probe has only gitVersion", async () => {
    const calls: string[] = [];
    const probe: EnvironmentProbe = {
      async gitVersion() {
        calls.push("gitVersion");
        return "git version 2.45.1";
      },
    };
    environmentReport(await probe.gitVersion(), "darwin");
    expect(calls).toEqual(["gitVersion"]);
    expect(Object.keys(probe)).toEqual(["gitVersion"]);
  });

  test("the Bun probe reads the installed git", async () => {
    expect(await bunEnvironmentProbe.gitVersion()).toMatch(/^git version \d+\./);
  });
});
