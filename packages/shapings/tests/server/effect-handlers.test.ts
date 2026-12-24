import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ForgePort, type RepoRef } from "@livespec/contracts";
import { InMemoryForge, ManualClock } from "@livespec/contracts/fakes";
import { createEffectDispatcher } from "@livespec/store";
import { LIVESPEC_LABEL_COLOR, commentMarker } from "../../src/domain/effects.ts";
import { FakeShapingForge } from "../fakes/index.ts";
import { shapingEffectHandlers } from "../../src/server/effect-handlers.ts";
import {
  P1,
  approveReview,
  brief,
  inReview,
  must,
  proposed,
  setupShapings,
  type Harness,
} from "./test-support.ts";

const REPO: RepoRef = { host: "forge.test", owner: "acme", name: "app" };
let h: Harness | undefined;
afterEach(async () => {
  await h?.dispose();
  h = undefined;
});

function forgeWith() {
  const forge = new InMemoryForge({
    marker: "<!-- m -->",
    clock: new ManualClock(new Date("2026-12-20T10:00:00Z")),
  });
  forge.addRepository({ repo: REPO, defaultBranch: "main", private: false });
  const port = new FakeShapingForge();
  port.set(P1, { forge, repo: REPO });
  return { forge, handlers: shapingEffectHandlers(port) };
}

const run = (
  handler: (e: {
    id: number;
    kind: string;
    idempotencyKey: string;
    payload: unknown;
  }) => Promise<void>,
  kind: string,
  key: string,
  payload: unknown,
) => handler({ id: 1, kind, idempotencyKey: key, payload });

async function newIssue(forge: ForgePort, title = "Issue") {
  const r = await forge.createIssue(REPO, { title, body: "b" });
  if (!r.ok) throw new Error("fixture");
  return r.value.number;
}

describe("effect handlers", () => {
  test("the label handler ensures the label then adds it", async () => {
    const { forge, handlers } = forgeWith();
    const n = await newIssue(forge);
    await run(handlers["shaping.issue-label"], "shaping.issue-label", "k", {
      projectId: P1,
      issue: n,
      label: "livespec:rate-limit",
    });
    const issue = must(await forge.getIssue(REPO, n));
    expect(issue.labels).toEqual(["livespec:rate-limit"]);
    expect(LIVESPEC_LABEL_COLOR).toBe("5319e7");
  });

  test("the comment handler posts the body and skips an existing comment", async () => {
    const { forge, handlers } = forgeWith();
    const n = await newIssue(forge);
    const key = "shaping:s-1:comment:1";
    const payload = { projectId: P1, issue: n, body: `Shaped.\n\n${commentMarker(key)}` };
    await run(handlers["shaping.issue-comment"], "shaping.issue-comment", key, payload);
    await run(handlers["shaping.issue-comment"], "shaping.issue-comment", key, payload);
    expect(must(await forge.getIssue(REPO, n)).comments).toHaveLength(1);
  });

  test("the change-issue handler creates a labelled issue and skips when one is open", async () => {
    const { forge, handlers } = forgeWith();
    const payload = { projectId: P1, label: "livespec:audit-log", title: "Audit", body: "b" };
    await run(handlers["shaping.change-issue"], "shaping.change-issue", "k", payload);
    await run(handlers["shaping.change-issue"], "shaping.change-issue", "k", payload);
    const open = must(await forge.listOpenIssues(REPO));
    expect(open).toHaveLength(1);
    expect(open[0]?.labels).toEqual(["livespec:audit-log"]);
  });

  test("a forge error makes the handler throw", async () => {
    const { forge, handlers } = forgeWith();
    const n = await newIssue(forge);
    forge.failNext("ensureLabel", "unavailable");
    await expect(
      run(handlers["shaping.issue-label"], "shaping.issue-label", "k", {
        projectId: P1,
        issue: n,
        label: "livespec:x",
      }),
    ).rejects.toThrow("ensureLabel");
  });

  test("a project without a forge makes the handler throw", async () => {
    const handlers = shapingEffectHandlers(new FakeShapingForge());
    await expect(
      run(handlers["shaping.issue-comment"], "shaping.issue-comment", "k", {
        projectId: P1,
        issue: 1,
        body: "b",
      }),
    ).rejects.toThrow("forge unavailable");
  });

  test("a malformed payload fails each handler", async () => {
    const { handlers } = forgeWith();
    for (const kind of [
      "shaping.issue-label",
      "shaping.issue-comment",
      "shaping.change-issue",
    ] as const) {
      await expect(run(handlers[kind], kind, "k", { projectId: P1 })).rejects.toThrow("malformed");
    }
  });
});

describe("a change without a related issue gets exactly one new issue", () => {
  test("dispatcher with recovery", async () => {
    const hh = (h = await setupShapings());
    const { forge, handlers } = forgeWith();
    const n = await newIssue(forge, "Rate limits");
    const b = brief({
      changes: [proposed("rate-limit", { covers: [n] }), proposed("audit-log")],
    });
    const s = await inReview(hh, b, {
      sources: [{ kind: "issue", number: n, version: "v1", title: "t" }],
    });
    must(await approveReview(hh.deps, s.id));
    expect((await hh.effects()).map((e) => e.kind).toSorted()).toEqual([
      "shaping.change-issue",
      "shaping.issue-comment",
      "shaping.issue-label",
    ]);
    const dispatcher = createEffectDispatcher({
      db: hh.store.db,
      handlers,
      clock: hh.deps.clock,
      onFailed: () => {},
      onError: (error) => {
        throw error;
      },
    });
    expect(await dispatcher.runDue()).toBe(3);
    await hh.store.db.updateTable("store_effects").set({ state: "running" }).execute();
    expect(await dispatcher.recover()).toBe(3);
    expect(await dispatcher.runDue()).toBe(3);
    const open = must(await forge.listOpenIssues(REPO));
    const created = open.filter((i) => i.number !== n);
    expect(created.map((i) => i.labels)).toEqual([["livespec:audit-log"]]);
    const covered = must(await forge.getIssue(REPO, n));
    expect(covered.labels).toEqual(["livespec:rate-limit"]);
    expect(covered.comments).toHaveLength(1);
    expect(idOf("project", "p1")).toBe(P1);
  });
});
