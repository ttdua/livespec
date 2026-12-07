import { expect, test } from "bun:test";
import type { Connection } from "../src/domain/account.ts";
import type { ConnectionRepository } from "../src/ports.ts";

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
}
