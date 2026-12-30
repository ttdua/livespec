import { afterEach, describe, expect, test } from "bun:test";
import type { SessionId, SessionUpdate } from "@livespec/contracts";
import { ScriptedAgentSession } from "@livespec/contracts/fakes";
import { createBed, ORIGIN, type Bed, type BedOptions } from "../testing/index.ts";
import { openIdle, openOk, scoutRequest, tokenOf, until } from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const SECRET = "s3cret-value";

/** A scout session in `/w`, launched with a stdio server whose variables are `env`. */
async function session(
  env: Record<string, string> = {},
  options: BedOptions = {},
): Promise<SessionId> {
  bed = await createBed({ sqlite: true, ...options });
  bed.mcp.plan = {
    ...bed.mcp.plan,
    mcpServers: [{ transport: "stdio", name: "s", command: "s", args: [], env }],
  };
  return openIdle(bed, scoutRequest({ cwd: "/w" }));
}

/** Emits the updates and waits until their `rows` activity rows are stored. */
async function record(id: SessionId, updates: readonly SessionUpdate[], rows = updates.length) {
  for (const u of updates) bed.port.emit(id, u);
  await until(async () => (await bed.repo.find(id))?.activityVersion === updates.length);
  const stored = await bed.pool.activity(id, { after: 0, limit: 100 });
  expect(stored).toHaveLength(rows);
  return stored;
}

const completed = (
  content: { diffs?: { path: string; oldText?: string; newText: string }[]; output?: string },
  name = "Edit a.ts",
): SessionUpdate => ({ kind: "tool-call", name, status: "completed", ...content });

describe("tool call detail", () => {
  test("Edited file is stored with its diff", async () => {
    const id = await session();
    await record(id, [
      completed({ diffs: [{ path: "/w/src/a.ts", oldText: "one", newText: "two" }] }),
    ]);
    expect(await bed.pool.activityDetail(id, 1)).toStrictEqual({
      diffs: [{ path: "src/a.ts", oldText: "one", newText: "two", cut: false }],
      omittedDiffs: 0,
    });
  });

  test("A reviewer's diff is relative to its worktree", async () => {
    bed = await createBed({ sqlite: true, tier: "broad" });
    const work = { kind: "reviewer", persona: "security" } as const;
    const id = await openIdle(bed, scoutRequest({ role: "reviewer", cwd: "/w", work }));
    const diffs = ["/w/src/a.ts", "/elsewhere/src/b.ts"].map((path) => ({ path, newText: "two" }));
    await record(id, [completed({ diffs })]);
    const shown = ["src/a.ts", "/elsewhere/src/b.ts"];
    expect((await bed.pool.activityDetail(id, 1))?.diffs.map((d) => d.path)).toEqual(shown);
    const [row] = await bed.pool.activity(id, { after: 0, limit: 5 });
    expect(row?.summary?.files.map((f) => f.path)).toEqual(shown);
  });

  test("Long output keeps its end", async () => {
    const id = await session();
    await record(id, [completed({ output: "a".repeat(11_808) + "b".repeat(8192) })]);
    expect((await bed.pool.activityDetail(id, 1))?.output).toStrictEqual({
      text: "b".repeat(8192),
      cut: true,
    });
  });

  test("Many diffs are bounded", async () => {
    const id = await session();
    const diffs = Array.from({ length: 25 }, (_, i) => ({ path: `/w/${i}`, newText: "n" }));
    diffs[0] = { path: "/w/0", newText: "x".repeat(8192) + "y".repeat(808) };
    await record(id, [completed({ diffs })]);
    const detail = await bed.pool.activityDetail(id, 1);
    expect([detail?.diffs.length, detail?.omittedDiffs]).toEqual([20, 5]);
    expect(detail?.diffs[0]).toStrictEqual({ path: "0", newText: "x".repeat(8192), cut: true });
  });
});

describe("secrets in activity", () => {
  const everything = async (id: SessionId) =>
    JSON.stringify([
      await bed.pool.activity(id, { after: 0, limit: 100 }),
      await bed.pool.activityDetail(id, 1),
    ]);

  test("Secret in a command's output", async () => {
    const id = await session({ TOKEN: SECRET });
    const [row] = await record(id, [
      completed(
        { output: SECRET, diffs: [{ path: "/w/a", newText: `key=${SECRET}` }] },
        `echo ${SECRET}`,
      ),
    ]);
    expect(row?.text).toBe("echo [redacted] completed");
    const detail = await bed.pool.activityDetail(id, 1);
    expect(detail?.output?.text).toBe("[redacted]");
    expect(detail?.diffs[0]?.newText).toBe("key=[redacted]");
    expect(await everything(id)).not.toContain(SECRET);
  });

  test("a longer secret split after a shorter one that is its prefix leaves no rest", async () => {
    const short = "https://api.example.com";
    const rest = "/hooks/T0/abc123";
    const id = await session({ API: short, HOOK: short + rest });
    const rows = await record(
      id,
      [
        { kind: "message", text: short },
        { kind: "message", text: rest },
      ],
      1,
    );
    expect(rows[0]?.text).toBe("[redacted]");
  });

  test("a secret path inside the working directory is removed from a diff path", async () => {
    bed = await createBed({ sqlite: true, knownSecrets: () => ["/w/keys/", "/w/k1.pem"] });
    const id = await openIdle(bed, scoutRequest({ cwd: "/w" }));
    const diffs = ["/w/keys/a.ts", "keys/b.ts", "/w/k1.pem", "/w/src/a.ts"].map((path) => ({
      path,
      newText: "n",
    }));
    await record(id, [completed({ diffs })]);
    const clean = ["[redacted]a.ts", "[redacted]b.ts", "[redacted]", "src/a.ts"];
    expect((await bed.pool.activityDetail(id, 1))?.diffs.map((d) => d.path)).toEqual(clean);
    const [row] = await bed.pool.activity(id, { after: 0, limit: 5 });
    expect(row?.summary?.files.map((f) => f.path)).toEqual(clean);
  });

  test("a secret holding the working directory leaves a diff path relative", async () => {
    bed = await createBed({ sqlite: true, knownSecrets: () => ["/w/private"] });
    const id = await openIdle(bed, scoutRequest({ cwd: "/w/private/repo" }));
    const diffs = [{ path: "/w/private/repo/src/a.ts", newText: "n" }];
    await record(id, [completed({ diffs })]);
    expect((await bed.pool.activityDetail(id, 1))?.diffs[0]?.path).toBe("src/a.ts");
    const [row] = await bed.pool.activity(id, { after: 0, limit: 5 });
    expect(row?.summary?.files[0]?.path).toBe("src/a.ts");
  });

  describe("a working directory behind a symbolic link", () => {
    const paths = {
      realpathOfDeepestExisting: async (path: string) => path.replace("/link/repo", "/real/repo"),
    };
    const forms = ["/link/repo", "/real/repo"];

    test.each(forms)("a secret path given in %s is removed in both forms", async (form) => {
      bed = await createBed({ sqlite: true, paths, knownSecrets: () => [`${form}/keys/k1.pem`] });
      const id = await openIdle(bed, scoutRequest({ cwd: "/link/repo" }));
      const both = forms.map((dir) => `${dir}/keys/k1.pem`);
      const diffs = [...both, "keys/k1.pem", "/real/repo/src/a.ts"].map((path) => ({
        path,
        newText: both.join(" "),
      }));
      await record(id, [
        completed({ diffs, output: both.join(" ") }, `cat ${both.join(" ")}`),
        { kind: "message", text: both.join(" ") },
      ]);
      const detail = await bed.pool.activityDetail(id, 1);
      const clean = ["[redacted]", "[redacted]", "[redacted]", "src/a.ts"];
      expect(detail?.diffs.map((d) => d.path)).toEqual(clean);
      expect(detail?.output?.text).toBe("[redacted] [redacted]");
      expect(await everything(id)).not.toContain("k1.pem");
    });

    test("the directory is resolved before the agent starts, so none of its updates is missed", async () => {
      const calls: string[] = [];
      const recorded = {
        realpathOfDeepestExisting: async (path: string) => {
          calls.push("resolve");
          return paths.realpathOfDeepestExisting(path);
        },
      };
      const recordStarts = ({ port }: Bed) => {
        const create = port.create.bind(port);
        const resume = port.resume.bind(port);
        Object.assign(port, {
          create: (req: Parameters<typeof create>[0]) => {
            calls.push("create");
            return create(req);
          },
          resume: (req: Parameters<typeof resume>[0]) => {
            calls.push("resume");
            return resume(req);
          },
        });
      };
      const first = await createBed({ sqlite: true, paths: recorded });
      recordStarts(first);
      await openIdle(first, scoutRequest({ cwd: "/link/repo" }));
      expect(calls).toEqual(["resolve", "create"]);
      await first.pool.dispose();
      bed = await createBed({ paths: recorded, continueFrom: first.shared });
      await bed.pool.recover(ORIGIN);
      expect(calls).toEqual(["resolve", "create", "resolve", "resume"]);
      await first.dispose();
    });

    test("a directory that cannot be resolved keeps its given form", async () => {
      const broken = {
        realpathOfDeepestExisting: () => Promise.reject(new Error("too many symbolic links")),
      };
      bed = await createBed({ sqlite: true, paths: broken });
      const id = await openIdle(bed, scoutRequest({ cwd: "/link/repo" }));
      await record(id, [completed({ diffs: [{ path: "/link/repo/a.ts", newText: "n" }] })]);
      expect((await bed.pool.activityDetail(id, 1))?.diffs[0]?.path).toBe("a.ts");
      expect(bed.logger.logs).toContainEqual({
        level: "warn",
        msg: "working directory not resolved",
        fields: { sessionId: id, error: "Error" },
      });
    });
  });

  test("an update queued behind a failed ending is still redacted", async () => {
    const id = await session({ TOKEN: SECRET });
    const setState = bed.repo.setState.bind(bed.repo);
    Object.assign(bed.repo, {
      setState: async (...a: Parameters<typeof setState>) => {
        if (a[1] === "failed") throw new Error("write refused");
        await setState(...a);
      },
    });
    bed.port.emit(id, { kind: "exited", code: 1 });
    bed.port.emit(id, { kind: "warning", message: SECRET });
    await until(async () => (await bed.repo.find(id))?.activityVersion === 1);
    expect((await bed.pool.activity(id, { after: 0, limit: 5 }))[0]?.text).toBe("[redacted]");
  });

  test("a dispose that fails to drain still ends the watches", async () => {
    bed = await createBed({ sqlite: true });
    let started = 0;
    let ended = 0;
    const subscribe = bed.port.subscribe.bind(bed.port);
    bed.port.subscribe = (...a) => {
      const stop = subscribe(...a);
      started += 1;
      return () => {
        ended += 1;
        stop();
      };
    };
    await openIdle(bed, scoutRequest());
    // The scheduling pass of a second launch hangs on a read that then fails.
    const reading = Promise.withResolvers<void>();
    const read = Promise.withResolvers<never>();
    const insert = bed.repo.insert.bind(bed.repo);
    Object.assign(bed.repo, {
      insert: async (...a: Parameters<typeof insert>) => {
        const stored = await insert(...a);
        const list = bed.repo.listBySubject.bind(bed.repo);
        let reads = 0;
        Object.assign(bed.repo, {
          listBySubject: (...q: Parameters<typeof list>) => {
            reads += 1;
            // The first read is the one `open` makes for the role of the new session.
            if (reads === 1) return list(...q);
            reading.resolve();
            return read.promise;
          },
        });
        return stored;
      },
    });
    await openOk(bed, scoutRequest({ taskId: "task-2" }));
    await reading.promise;
    const disposed = bed.pool.dispose();
    read.reject(new Error("read failed"));
    await expect(disposed).rejects.toThrow("read failed");
    expect(started).toBeGreaterThan(0);
    expect(ended).toBe(started);
    bed.pool.dispose = async () => undefined;
  });

  test("a secret across the output's cut leaves no part of it", async () => {
    const id = await session({ TOKEN: SECRET });
    await record(id, [completed({ output: SECRET + "b".repeat(8185) })]);
    expect((await bed.pool.activityDetail(id, 1))?.output?.text).toBe("dacted]" + "b".repeat(8185));
  });

  test("the header values and the session token are secrets", async () => {
    const id = await session();
    const token = tokenOf(bed, id);
    const [row] = await record(id, [{ kind: "warning", message: `got Bearer ${token}; ${token}` }]);
    expect(row?.text).toBe("got [redacted]; [redacted]");
  });

  test("Secret known after the launch", async () => {
    const known: string[] = [];
    const id = await session({}, { knownSecrets: () => known });
    known.push("forge-token-123");
    await record(id, [completed({ output: "forge-token-123" })]);
    expect((await bed.pool.activityDetail(id, 1))?.output?.text).toBe("[redacted]");
  });

  test("Secret in a message and a permission title", async () => {
    const id = await session({ TOKEN: SECRET });
    const rows = await record(
      id,
      [
        { kind: "message", text: "the key is s3cret" },
        { kind: "message", text: "-value" },
        {
          kind: "permission",
          tool: `echo ${SECRET}`,
          toolKind: "execute",
          decision: "allowed",
          reason: "no-location",
        },
      ],
      2,
    );
    expect(rows[0]?.text).toBe("the key is [redacted]");
    expect(rows[1]?.text).not.toContain(SECRET);
  });

  test("Short values are left alone", async () => {
    const id = await session({ FLAG: "true" });
    await record(id, [completed({ output: "true" })]);
    expect((await bed.pool.activityDetail(id, 1))?.output?.text).toBe("true");
  });

  test("a launch warning is redacted", async () => {
    bed = await createBed({ sqlite: true, knownSecrets: () => ["forge-token-123"] });
    bed.mcp.plan = {
      ...bed.mcp.plan,
      skipped: [{ name: "docs", reason: "forge-token-123" as "missing-variable" }],
    };
    const id = await openIdle(bed, scoutRequest());
    await until(async () => (await bed.repo.find(id))?.activityVersion === 1);
    const [row] = await bed.pool.activity(id, { after: 0, limit: 5 });
    expect(row?.text).toBe("server docs skipped: [redacted]");
  });

  test("a resumed session still removes its secrets", async () => {
    const id = await session({ TOKEN: SECRET });
    const first = bed;
    await first.pool.dispose();
    const port = new ScriptedAgentSession();
    bed = await createBed({ continueFrom: { ...first.shared, port } });
    try {
      bed.mcp.plan = first.mcp.plan;
      await bed.pool.recover(ORIGIN);
      await until(() => bed.port.requestOf(id) !== undefined);
      bed.port.emit(id, { kind: "warning", message: SECRET });
      await until(async () => (await bed.repo.find(id))?.activityVersion === 1);
      expect((await bed.pool.activity(id, { after: 0, limit: 5 }))[0]?.text).toBe("[redacted]");
    } finally {
      await bed.pool.dispose();
      bed = first;
    }
  });

  test("an update caught by the pool's disposal is not stored unredacted", async () => {
    const id = await session({ TOKEN: SECRET });
    const find = bed.repo.find.bind(bed.repo);
    const reading = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    Object.assign(bed.repo, {
      find: async (s: SessionId) => {
        const found = await find(s);
        reading.resolve();
        await released.promise;
        return found;
      },
    });
    bed.port.emit(id, { kind: "warning", message: SECRET });
    await reading.promise;
    const disposed = bed.pool.dispose();
    released.resolve();
    await disposed;
    expect(JSON.stringify(await bed.pool.activity(id, { after: 0, limit: 5 }))).not.toContain(
      SECRET,
    );
  });
});
