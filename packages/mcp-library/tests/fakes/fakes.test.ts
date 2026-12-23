import { domainError, err, idOf, ok } from "@livespec/contracts";
import { describe, expect, test } from "bun:test";
import {
  InMemoryKeychain,
  InMemoryProjectDirectory,
  InMemorySecretSource,
  ScriptedProbe,
} from "./index.ts";

describe("fakes", () => {
  test("secret source returns values and records requests", async () => {
    const s = new InMemorySecretSource({ A: "1" });
    expect(await s.get("A")).toEqual({ value: "1", origin: "environment" });
    expect(await s.get("B")).toBeUndefined();
    expect(s.requested).toEqual(["A", "B"]);
  });
  test("keychain reads service/name and can throw", async () => {
    const k = new InMemoryKeychain({ "svc/n": "v" });
    expect(await k.get({ service: "svc", name: "n" })).toBe("v");
    expect(await k.get({ service: "svc", name: "x" })).toBeNull();
    const bad = new InMemoryKeychain({}, { throws: true });
    await expect(bad.get({ service: "a", name: "b" })).rejects.toThrow();
  });
  test("scripted probe records calls", async () => {
    const p = new ScriptedProbe();
    p.script("docs", ok([{ name: "t", description: "d" }]));
    p.script("bad", err(domainError("timeout", "slow")));
    const spec = { transport: "stdio", name: "docs", command: "/x", args: [], env: {} } as const;
    expect(await p.listTools(spec, { timeoutMs: 5 })).toEqual(
      ok([{ name: "t", description: "d" }]),
    );
    expect(p.calls).toEqual([{ spec, timeoutMs: 5 }]);
  });
  test("project directory", async () => {
    const id = idOf("project", "p1");
    const d = new InMemoryProjectDirectory([id]);
    expect(await d.exists(id)).toBe(true);
    expect(await d.exists(idOf("project", "p2"))).toBe(false);
  });
});
