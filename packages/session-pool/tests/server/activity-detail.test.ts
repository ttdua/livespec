import { afterEach, describe, expect, test } from "bun:test";
import type { SessionId, SessionUpdate } from "@livespec/contracts";
import { ScriptedAgentSession } from "@livespec/contracts/fakes";
import { createBed, ORIGIN, type Bed, type BedOptions } from "../testing/index.ts";
import { openIdle, scoutRequest, tokenOf, until } from "../testing/support.ts";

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
