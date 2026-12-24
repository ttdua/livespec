import { describe, expect, test } from "bun:test";
import {
  SESSION_ROLES,
  domainError,
  idOf,
  isRecord,
  type ProjectId,
  type RepoRef,
  type SessionRole,
} from "@livespec/contracts";
import { InMemoryForge, ManualClock } from "@livespec/contracts/fakes";
import {
  createReferenceSearch,
  createReferencesProjector,
  referencesMigrations,
  type IndexedItem,
  type ReferencesTables,
} from "@livespec/references/server";
import { fakeItemSource } from "@livespec/references/testing";
import { attachProjectors, transact, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { noopTracer } from "@livespec/contracts/fakes";
import type { SessionBinding } from "../../src/domain/binding.ts";
import {
  unavailableProjectForge,
  unavailableStatusReader,
  type ReferenceReader,
  type StatusReader,
  type SubjectStatus,
} from "../../src/ports.ts";
import { createToolRegistry } from "../../src/services/registry.ts";
import { createToolCalls } from "../../src/services/tool-calls.ts";
import { fakeProjectForge } from "../testing/project-forge.ts";
import { RecordingAuditLog } from "../testing/recording-audit-log.ts";
import { recordingLogger, recordingTracer } from "../testing/recording.ts";
import { InMemoryStatusReader } from "../testing/status-reader.ts";
import { createSharedReadTools } from "../../src/tools/shared-read.ts";

const idField = (x: unknown): string => (isRecord(x) && typeof x.id === "string" ? x.id : "");

const P1 = idOf("project", "p1");
const P2 = idOf("project", "p2");
const repo: RepoRef = { host: "github.com", owner: "o", name: "r" };
const NON_ORCHESTRATOR = SESSION_ROLES.filter((r) => r !== "orchestrator");

const bind = (role: SessionRole = "main", projectId: ProjectId = P1): SessionBinding => ({
  sessionId: idOf("session", "s1"),
  projectId,
  subject: { kind: "change", id: idOf("change", "c1") },
  role,
  taskId: "t1",
});

const indexed = (id: string, title: string, version = 1): IndexedItem => ({
  kind: "change",
  id,
  version,
  title,
  path: "",
  text: "",
  state: "open",
  open: true,
  updatedAt: new Date(0),
});

const status: SubjectStatus = {
  subject: { kind: "change", id: "c1", title: "T" },
  phase: "plan",
  status: "active",
  openRequests: [{ id: "r1", kind: "question", title: "Q" }],
  units: [{ id: "u1", title: "U", status: "todo" }],
  allowedActions: ["submit"],
};

async function setup() {
  const ts = await createTestStore<OutboxTables & ReferencesTables>({
    modules: [referencesMigrations],
  });
  const clock = new ManualClock(new Date(0));
  const itemsByProject: Record<string, IndexedItem[]> = {
    p1: [indexed("c1", "Cache layer", 3), indexed("c2", "Cache warmup")],
    p2: [indexed("c9", "Cache secret"), indexed("c8", "Only elsewhere")],
  };
  attachProjectors(ts.db, [
    createReferencesProjector(
      [
        fakeItemSource("t", {
          "change.created": (e) =>
            (itemsByProject[e.projectId] ?? []).map((item) => ({ op: "upsert", item })),
        }),
      ],
      (index) => index,
    ),
  ]);
  for (const p of [P1, P2]) {
    await transact(ts.db, clock, async (uow) => {
      uow.recordEvent({
        id: idOf("event", `e-${p}`),
        type: "change.created",
        occurredAt: new Date(0),
        projectId: p,
        payload: { changeId: idOf("change", "c1"), name: "n" },
      });
    });
  }
  const forge = new InMemoryForge({ marker: "<!-- m -->", clock });
  forge.addRepository({ repo, defaultBranch: "main", private: false });
  const issue = await forge.createIssue(repo, { title: "Bug", body: "details" });
  const issueNo = issue.ok ? issue.value.number : -1;
  await forge.comment(repo, issueNo, "first comment");
  forge.setBranchHead(repo, "feat", "sha1");
  const pr = await forge.createPullRequest(repo, {
    title: "PR",
    body: "b",
    head: "feat",
    base: "main",
  });
  const prNo = pr.ok ? pr.value.number : -1;
  forge.setChecks(repo, prNo, [{ name: "ci", state: "success" }]);

  const statuses = new InMemoryStatusReader();
  const build = (
    projectForge = fakeProjectForge({ p1: { forge, repo } }),
    st: StatusReader = statuses,
    references: ReferenceReader = createReferenceSearch({ db: ts.db, tracer: noopTracer }),
  ) => {
    const registry = createToolRegistry();
    for (const t of createSharedReadTools({
      status: st,
      references,
      projectForge,
    }))
      registry.register(t);
    const calls = createToolCalls({
      registry,
      audit: new RecordingAuditLog(),
      logger: recordingLogger(),
      tracer: recordingTracer(),
      clock,
    });
    return { registry, calls };
  };
  return { ...build(), build, statuses, issueNo, prNo, ts };
}

describe("shared read tools", () => {
  test("Status of the bound subject", async () => {
    const s = await setup();
    s.statuses.set("c1", status);
    expect(await s.calls.call(bind(), "get_status", {})).toEqual({ outcome: "ok", data: status });
  });

  test("Status of a project subject", async () => {
    const s = await setup();
    const projectStatus: SubjectStatus = {
      subject: { kind: "project", id: "p1", title: "P" },
      phase: "",
      status: "",
      openRequests: [],
      units: [{ id: "c1", title: "C", status: "active", issues: [12] }],
      allowedActions: [],
    };
    s.statuses.set("p1", projectStatus);
    const b: SessionBinding = {
      ...bind("orchestrator"),
      subject: { kind: "project", id: idOf("project", "p1") },
    };
    expect(await s.calls.call(b, "get_status", {})).toEqual({ outcome: "ok", data: projectStatus });
  });

  test("Status port error", async () => {
    const s = await setup();
    s.statuses.set("c1", domainError("not-found", "x"));
    const r = await s.calls.call(bind(), "get_status", {});
    expect(r).toMatchObject({ outcome: "failed", code: "not-found" });
  });

  test("Unwired status reader fails unavailable", async () => {
    const s = await setup();
    const { calls } = s.build(undefined, unavailableStatusReader);
    expect(await calls.call(bind(), "get_status", {})).toMatchObject({
      outcome: "failed",
      code: "unavailable",
    });
  });

  test("Read a current item", async () => {
    const s = await setup();
    const r = await s.calls.call(bind(), "read_item", { reference: "ref:change/c2@1" });
    expect(r).toMatchObject({
      outcome: "ok",
      data: { status: "current", referencedVersion: 1, item: { id: "c2", version: 1 } },
    });
  });

  test("Read an item that changed", async () => {
    const s = await setup();
    const r = await s.calls.call(bind(), "read_item", { reference: "ref:change/c1@2" });
    expect(r).toMatchObject({
      outcome: "ok",
      data: { status: "changed", referencedVersion: 2, item: { version: 3 } },
    });
    expect(r).toMatchObject({ data: { item: { updatedAt: new Date(0).toISOString() } } });
  });

  test("Forge down without a copy", async () => {
    const s = await setup();
    const forgeDown: ReferenceReader = {
      search: async () => [],
      resolve: async () => ({ status: "unavailable", referencedVersion: 1 }),
    };
    const { calls } = s.build(undefined, undefined, forgeDown);
    expect(await calls.call(bind(), "read_item", { reference: "ref:issue/12@1" })).toEqual({
      outcome: "ok",
      data: { status: "unavailable", referencedVersion: 1 },
    });
  });

  test("Malformed reference", async () => {
    const s = await setup();
    expect(await s.calls.call(bind(), "read_item", { reference: "chg:c1" })).toMatchObject({
      outcome: "failed",
      code: "invalid-reference",
    });
  });

  test("Another project's item is missing", async () => {
    const s = await setup();
    const r = await s.calls.call(bind(), "read_item", { reference: "ref:change/c8@1" });
    expect(r).toMatchObject({ outcome: "ok", data: { status: "missing" } });
    expect(await s.calls.call(bind(), "search_project", { query: "Only elsewhere" })).toEqual({
      outcome: "ok",
      data: [],
    });
  });

  test("Search within the project", async () => {
    const s = await setup();
    const r = await s.calls.call(bind(), "search_project", { query: "cache" });
    expect(r.outcome).toBe("ok");
    const ids = r.outcome === "ok" && Array.isArray(r.data) ? r.data.map((x) => idField(x)) : [];
    expect(ids.toSorted((a, b) => a.localeCompare(b))).toEqual(["c1", "c2"]);
  });

  test("Out-of-range search arguments", async () => {
    const s = await setup();
    for (const args of [
      { query: "" },
      { query: "cache", limit: 0 },
      { query: "cache", extra: 1 },
    ]) {
      expect((await s.calls.call(bind(), "search_project", args)).outcome).toBe("invalid");
    }
  });

  test("Read an issue from the project's forge", async () => {
    const s = await setup();
    const r = await s.calls.call(bind(), "read_forge", { item: "issue", number: s.issueNo });
    expect(r).toMatchObject({ outcome: "ok", data: { title: "Bug" } });
    const serialised = JSON.stringify(r.outcome === "ok" ? r.data : undefined);
    expect(serialised).toContain("first comment");
    expect(serialised).toContain("details");
  });

  test("Read checks of a pull request", async () => {
    const s = await setup();
    const r = await s.calls.call(bind(), "read_forge", { item: "checks", number: s.prNo });
    expect(r).toMatchObject({ outcome: "ok", data: { state: "success", checks: [{}] } });
  });

  test("Read a pull request", async () => {
    const s = await setup();
    const r = await s.calls.call(bind(), "read_forge", { item: "pull_request", number: s.prNo });
    expect(r).toMatchObject({ outcome: "ok", data: { title: "PR" } });
  });

  test("Missing forge item", async () => {
    const s = await setup();
    expect(
      await s.calls.call(bind(), "read_forge", { item: "pull_request", number: 99 }),
    ).toMatchObject({ outcome: "failed", code: "not-found" });
  });

  test("Project without a forge is not reachable", async () => {
    const s = await setup();
    expect(
      await s.calls.call(bind("main", P2), "read_forge", { item: "issue", number: s.issueNo }),
    ).toMatchObject({ outcome: "failed", code: "not-found" });
  });

  test("Unwired forge", async () => {
    const s = await setup();
    const { calls } = s.build(unavailableProjectForge);
    expect(await calls.call(bind(), "read_forge", { item: "issue", number: 1 })).toMatchObject({
      outcome: "failed",
      code: "unavailable",
    });
  });

  test("All four tools are listed for each non-orchestrator role", async () => {
    const s = await setup();
    for (const role of NON_ORCHESTRATOR) {
      expect(
        s.registry
          .list(role)
          .map((t) => t.name)
          .toSorted(),
      ).toEqual(["get_status", "read_forge", "read_item", "search_project"]);
    }
  });
});
