import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { profileFor } from "./profiles.ts";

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

describe("profileFor", () => {
  test("pi-acp by basename gives the pi profile", () => {
    for (const c of ["pi-acp", "/usr/local/bin/pi-acp"]) {
      const p = profileFor(c);
      expect(p.name).toBe("pi");
      expect(p.steering).toBe("hold");
      expect(p.usageSource).toBe("pi-meta");
    }
  });
  test("pi session metadata names excluded tools and skills", () => {
    const meta = profileFor("pi-acp").sessionMeta(
      req({ excludeTools: ["write"], skillPaths: ["/s/a"] }),
    );
    expect(meta).toEqual({ piAcp: { excludeTools: ["write"], skills: ["/s/a"] } });
  });
  test("pi metadata omits empty keys", () => {
    expect(profileFor("pi-acp").sessionMeta(req({ excludeTools: [] }))).toEqual({ piAcp: {} });
  });
  test("anything else is the default profile", () => {
    const p = profileFor("claude-agent-acp");
    expect(p.name).toBe("default");
    expect(p.steering).toBe("ext");
    expect(p.usageSource).toBe("usage");
    expect(p.sessionMeta(req({}))).toBeUndefined();
  });
});
