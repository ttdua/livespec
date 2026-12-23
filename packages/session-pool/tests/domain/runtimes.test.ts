import { describe, expect, test } from "bun:test";
import { knownRuntimes } from "../../src/index.ts";
import { profileFor } from "../../src/domain/profiles.ts";
import { runtimesFrom } from "../../src/domain/runtimes.ts";

const agent = (command: string, ...args: string[]) => ({ command, args });
const pi = profileFor(agent("pi-acp"));
const def = profileFor(agent("goose", "acp"));

describe("runtimesFrom", () => {
  test("A launchable profile joins the catalog", () => {
    const extra = { ...def, launch: { label: "Extra", command: "extra-acp", args: [] } };
    expect(runtimesFrom([pi, extra, def])).toEqual([
      { profile: "pi", label: "pi (pi-acp)", command: "pi-acp", args: [], skillDelivery: "flag" },
      { profile: "default", label: "Extra", command: "extra-acp", args: [], skillDelivery: "flag" },
    ]);
  });
});

describe("knownRuntimes", () => {
  test("Default runtimes are listed", () => {
    const runtimes = knownRuntimes();
    expect(runtimes).toEqual([
      { profile: "pi", label: "pi (pi-acp)", command: "pi-acp", args: [], skillDelivery: "flag" },
      {
        profile: "pig",
        label: "PiG (pi-acp)",
        command: "pi-acp",
        args: ["--runtime", "pig"],
        skillDelivery: "flag",
      },
      {
        profile: "opencode",
        label: "opencode (opencode acp)",
        command: "opencode",
        args: ["acp"],
        skillDelivery: "project-dir",
      },
      {
        profile: "claude",
        label: "Claude (claude-agent-acp)",
        command: "npx",
        args: ["-y", "@agentclientprotocol/claude-agent-acp@0.117.1"],
        skillDelivery: "project-dir",
      },
    ]);
    expect(runtimes.some((r) => r.profile === "default")).toBe(false);
  });

  test("Each runtime selects its own profile", () => {
    for (const r of knownRuntimes()) {
      expect(profileFor({ command: r.command, args: r.args }).name).toBe(r.profile);
    }
  });
});
