import { describe, expect, test } from "bun:test";
import { SESSION_ROLES, idOf } from "@livespec/contracts";
import { accepts, profileFor } from "../../src/domain/profiles.ts";

const req = (over: { excludeTools?: readonly string[]; skillPaths?: readonly string[] }) => ({
  sessionId: idOf("session", "s"),
  agentId: idOf("agent", "a"),
  model: { agentId: idOf("agent", "a"), modelId: "m" },
  effort: "low" as const,
  cwd: "/w",
  role: "main" as const,
  tools: [],
  skillPaths: over.skillPaths ?? [],
  mcpServers: [],
  ...(over.excludeTools === undefined ? {} : { excludeTools: over.excludeTools }),
});

const agent = (command: string, ...args: string[]) => ({ command, args });
const pi = profileFor(agent("pi-acp"));
const pig = profileFor(agent("pi-acp", "--runtime", "pig"));
const opencode = profileFor(agent("opencode", "acp"));
const claude = profileFor(agent("claude-agent-acp"));
const other = profileFor(agent("goose", "acp"));

describe("profileFor", () => {
  test("Profiles by command", () => {
    expect(profileFor(agent("/opt/bin/pi-acp")).name).toBe("pi");
    expect(opencode.name).toBe("opencode");
    expect(profileFor(agent("/usr/local/bin/ocd", "acp")).name).toBe("opencode");
    const pinned = agent("npx", "-y", "@agentclientprotocol/claude-agent-acp@0.117.1");
    expect(profileFor(pinned).name).toBe("claude");
    expect(profileFor(agent("bunx", "claude-agent-acp")).name).toBe("claude");
    expect(profileFor(agent("pnpx", "claude-agent-acp@1.0.0")).name).toBe("claude");
    expect(other.name).toBe("default");
  });

  test("pi-acp picks its profile from --runtime", () => {
    expect(pig.name).toBe("pig");
    expect(profileFor(agent("pi-acp", "--runtime=pig")).name).toBe("pig");
    expect(profileFor(agent("pi-acp", "--runtime", "pi")).name).toBe("pi");
    expect(profileFor(agent("pi-acp")).name).toBe("pi");
    expect(profileFor(agent("pig-acp")).name).toBe("default");
  });

  test("pig profile values", () => {
    expect(pig.reportedNames).toEqual(["pi-acp"]);
    expect(pig.steering).toBe("ext");
    expect(pig.usageSource).toBe("pi-meta");
    expect(pig.skillDelivery).toBe("flag");
    expect(pig.readOnly).toBe("exclude");
    expect(pig.launch).toEqual({
      label: "PiG (pi-acp)",
      command: "pi-acp",
      args: ["--runtime", "pig"],
    });
    expect(pig.mode("reviewer")).toBeUndefined();
    expect(pig.env("reviewer")).toEqual({});
    const r = req({ excludeTools: ["edit", "write"], skillPaths: ["/s/a"] });
    expect(pig.sessionMeta(r)).toEqual(pi.sessionMeta(r));
  });

  test("pi profile values", () => {
    expect(pi.reportedNames).toEqual(["pi-acp"]);
    expect(pi.steering).toBe("ext");
    expect(pi.usageSource).toBe("pi-meta");
    expect(pi.skillDelivery).toBe("flag");
    expect(pi.readOnly).toBe("exclude");
    expect(pi.launch).toEqual({ label: "pi (pi-acp)", command: "pi-acp", args: [] });
    for (const r of SESSION_ROLES) {
      expect(pi.mode(r)).toBeUndefined();
      expect(pi.env(r)).toEqual({});
    }
  });

  test("opencode profile values", () => {
    expect(opencode.reportedNames).toEqual(["OpenCode"]);
    expect(opencode.steering).toBe("ext");
    expect(opencode.usageSource).toBe("usage");
    expect(opencode.skillDelivery).toBe("project-dir");
    expect(opencode.readOnly).toBe("permission");
    expect(opencode.launch).toEqual({
      label: "opencode (opencode acp)",
      command: "opencode",
      args: ["acp"],
    });
    for (const r of SESSION_ROLES) expect(opencode.mode(r)).toBeUndefined();
  });

  test("Claude profile values", () => {
    expect(claude.reportedNames).toEqual(["@agentclientprotocol/claude-agent-acp"]);
    expect(claude.steering).toBe("ext");
    expect(claude.usageSource).toBe("usage");
    expect(claude.skillDelivery).toBe("project-dir");
    expect(claude.readOnly).toBe("deny-list");
    expect(claude.launch).toEqual({
      label: "Claude (claude-agent-acp)",
      command: "npx",
      args: ["-y", "@agentclientprotocol/claude-agent-acp@0.117.1"],
    });
    for (const r of SESSION_ROLES) {
      expect(claude.mode(r)).toBe("bypassPermissions");
      expect(claude.env(r)).toEqual({});
    }
  });

  test("codex-acp selects the default profile, which holds", () => {
    const codex = profileFor(agent("/usr/local/bin/codex-acp"));
    expect(codex.name).toBe("default");
    expect(codex.steering).toBe("hold");
  });

  test("default profile values", () => {
    expect(other.reportedNames).toBe("any");
    expect(other.steering).toBe("hold");
    expect(other.usageSource).toBe("usage");
    expect(other.skillDelivery).toBeUndefined();
    expect(other.readOnly).toBe("none");
    expect(other.launch).toBeUndefined();
    expect(other.mode("reviewer")).toBeUndefined();
    expect(other.env("reviewer")).toEqual({});
    expect(other.sessionMeta(req({}))).toBeUndefined();
  });

  test("opencode env only for read-only roles", () => {
    expect(opencode.env("reviewer")).toEqual({
      OPENCODE_CONFIG_CONTENT: '{"permission":{"edit":"ask"}}',
    });
    expect(opencode.env("implementer")).toEqual({});
  });

  test("pi session metadata names excluded tools and skills", () => {
    const meta = pi.sessionMeta(req({ excludeTools: ["write"], skillPaths: ["/s/a"] }));
    expect(meta).toEqual({ piAcp: { excludeTools: ["write"], skills: ["/s/a"] } });
  });

  test("pi metadata omits empty keys", () => {
    expect(pi.sessionMeta(req({ excludeTools: [] }))).toEqual({ piAcp: {} });
  });

  test("Claude reviewer has no edit tools", () => {
    expect(claude.sessionMeta(req({ excludeTools: ["web_search", "edit", "write"] }))).toEqual({
      claudeCode: {
        options: { disallowedTools: ["web_search", "Edit", "MultiEdit", "NotebookEdit", "Write"] },
      },
    });
  });

  test("Claude implementer has every tool", () => {
    expect(claude.sessionMeta(req({}))).toBeUndefined();
    expect(claude.sessionMeta(req({ excludeTools: [] }))).toBeUndefined();
  });
});

describe("accepts", () => {
  test("accepts", () => {
    expect(accepts(pi, "pi-acp")).toBe(true);
    expect(accepts(pi, "OpenCode")).toBe(false);
    expect(accepts(other, "anything")).toBe(true);
  });
});
