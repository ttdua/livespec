import { expect, test } from "bun:test";
import type { Connection } from "../src/domain/account.ts";
import type { ScopeReport } from "../src/domain/scope-report.ts";
import type { ConnectionRepository } from "../src/ports.ts";

const OK: ScopeReport = { status: "ok" };
const UNKNOWN: ScopeReport = { status: "unknown", reason: "fine-grained token" };

type Made = { repo: ConnectionRepository } & AsyncDisposable;

const github = (user: string, at: number): Connection => ({
  ref: `github:github.com:${user}`,
  forge: "github",
  host: "github.com",
  user,
  connectedAt: new Date(at),
});

/** Shared behaviour every `ConnectionRepository` must satisfy. */
export function connectionRepositoryContract(make: () => Promise<Made>): void {
  test("add then get returns the same fields", async () => {
    await using m = await make();
    const c = github("alice", 1_000);
    await m.repo.add(c);
    expect(await m.repo.get(c.ref)).toEqual(c);
  });

  test("Connect twice keeps the first connectedAt", async () => {
    await using m = await make();
    await m.repo.add(github("alice", 1_000));
    await m.repo.add(github("alice", 9_000));
    expect((await m.repo.get("github:github.com:alice"))?.connectedAt).toEqual(new Date(1_000));
    expect(await m.repo.list()).toHaveLength(1);
  });

  test("list is ordered by connectedAt", async () => {
    await using m = await make();
    await m.repo.add(github("late", 3_000));
    await m.repo.add(github("early", 1_000));
    await m.repo.add(github("mid", 2_000));
    expect((await m.repo.list()).map((c) => c.user)).toEqual(["early", "mid", "late"]);
  });

  test("Unknown reference gives undefined", async () => {
    await using m = await make();
    expect(await m.repo.get("github:github.com:nobody")).toBeUndefined();
  });

  test("Reference with a port", async () => {
    await using m = await make();
    const c: Connection = {
      ref: "gitea:git.example:3000:work",
      forge: "gitea",
      host: "git.example:3000",
      user: "bob",
      teaLogin: "work",
      baseUrl: "https://git.example:3000",
      connectedAt: new Date(5_000),
    };
    await m.repo.add(c);
    expect(await m.repo.get(c.ref)).toEqual(c);
  });

  test("add returns true when inserted and false when present", async () => {
    await using m = await make();
    expect(await m.repo.add(github("alice", 1_000))).toBe(true);
    expect(await m.repo.add(github("alice", 9_000))).toBe(false);
  });

  test("saveReport stores and replaces", async () => {
    await using m = await make();
    const c = github("alice", 1_000);
    await m.repo.add(c);
    expect(await m.repo.saveReport(c.ref, OK, new Date(2_000))).toBe(true);
    expect((await m.repo.list())[0]?.scope).toEqual({ report: OK, checkedAt: new Date(2_000) });
    expect(await m.repo.saveReport(c.ref, UNKNOWN, new Date(3_000))).toBe(true);
    expect(await m.repo.list()).toEqual([
      { ...c, scope: { report: UNKNOWN, checkedAt: new Date(3_000) } },
    ]);
  });

  test("saveReport on an unknown ref returns false and lists nothing", async () => {
    await using m = await make();
    expect(await m.repo.saveReport("github:github.com:nobody", OK, new Date(1))).toBe(false);
    expect(await m.repo.list()).toEqual([]);
  });

  test("list has scope only for checked connections", async () => {
    await using m = await make();
    await m.repo.add(github("checked", 1_000));
    await m.repo.add(github("fresh", 2_000));
    await m.repo.saveReport("github:github.com:checked", OK, new Date(5_000));
    const [checked, fresh] = await m.repo.list();
    expect(checked?.scope).toEqual({ report: OK, checkedAt: new Date(5_000) });
    expect(fresh).toBeDefined();
    expect(fresh !== undefined && "scope" in fresh).toBe(false);
  });

  test("list is ordered by instant then ref", async () => {
    await using m = await make();
    await m.repo.add(github("b", 1_000));
    await m.repo.add(github("a", 1_000));
    await m.repo.add(github("c", 500));
    expect((await m.repo.list()).map((c) => c.user)).toEqual(["c", "a", "b"]);
  });
}
