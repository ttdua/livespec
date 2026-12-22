import { describe, expect, test } from "bun:test";
import {
  idOf,
  type EventOf,
  type GitAuth,
  type Result,
  type WorkingFile,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { recordingLogger, recordingTracer } from "../support/recording.ts";
import type { ChangeRef } from "../../src/workspace/refs.ts";
import { RepoWorkspace } from "../../src/workspace/repo-workspace.ts";
import {
  SpecsExport,
  type SpecsExportTarget,
  type SpecsWorkspace,
} from "../../src/specs-export/specs-export.ts";

const URL_ = "https://h/acme/app";
const AUTH: GitAuth = { username: "u", token: "secret-token" };
const REF: ChangeRef = { root: "/p", owner: "acme", repo: "app", change: "add-login" };
const WT = "/p/acme/app/.worktrees/add-login";
const NOW = new Date("2026-12-08T00:00:00Z");
const TARGET: SpecsExportTarget = {
  projectId: idOf("project", "project-1"),
  changeId: idOf("change", "change-1"),
  repo: REF,
};

type FakeSource = {
  files: WorkingFile[];
  calls: number;
  onRender?: () => void;
  render(): Promise<readonly WorkingFile[]>;
};

/** Narrows the commit sha of an export that is known to have committed. */
function committed(sha: string | null): string {
  if (sha === null) throw new Error("expected an export commit");
  return sha;
}

function must<T, E extends { code: string; message: string }>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.error.code}: ${r.error.message}`);
  return r.value;
}
const code = (r: Result<unknown, { code: string }>): string => (r.ok ? "ok" : r.error.code);
const file = (path: string, content = "c"): WorkingFile => ({ path, content });

async function setup(wrap: (ws: RepoWorkspace) => SpecsWorkspace = (ws) => ws) {
  const git = new InMemoryGit();
  git.createRemote(URL_, { "README.md": "x" }, AUTH);
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const ws = new RepoWorkspace({ git, logger, tracer });
  must(await ws.openProject(REF, { url: URL_, auth: AUTH }));
  must(await ws.openChange(REF, { from: "main" }));
  const bus = new InMemoryEventBus();
  const source: FakeSource = {
    files: [],
    calls: 0,
    async render() {
      source.calls += 1;
      source.onRender?.();
      return source.files;
    },
  };
  const svc = new SpecsExport({
    source,
    workspace: wrap(ws),
    bus,
    ids: new SequentialIdGenerator(),
    clock: new ManualClock(NOW),
    logger,
    tracer,
  });
  const head = async () => must(await git.status(WT)).head;
  return { git, ws, bus, source, svc, logger, tracer, head };
}

async function seed(git: InMemoryGit, files: Record<string, string>, message = "seed") {
  for (const [path, content] of Object.entries(files)) await git.writeFile(WT, path, content);
  return must(await git.commitAll(WT, { message })).sha;
}

async function remoteBranch(git: InMemoryGit): Promise<string | null> {
  must(await git.clone(URL_, "/check", AUTH));
  must(await git.fetch("/check", AUTH));
  const r = await git.resolveRef("/check", "origin/livespec/add-login");
  if (r.ok) return r.value;
  expect(r.error.code).toBe("not-found");
  return null;
}

describe("SpecsExport export", () => {
  test("service runs on fakes", async () => {
    const { git, source, svc } = await setup();
    source.files = [file("specs/a/spec.md", "A")];
    const sha = must(await svc.export(TARGET));
    expect(sha).not.toBeNull();
    expect(await git.readFile(WT, "specs/a/spec.md")).toBe("A");
  });

  test("delta appears in the export", async () => {
    const { git, source, svc } = await setup();
    const content = "### Requirement: Per-IP cap\r\nbytes\n";
    source.files = [file("specs/rate-limit/spec.md", content)];
    must(await svc.export(TARGET));
    expect(await git.readFile(WT, "specs/rate-limit/spec.md")).toBe(content);
  });

  test("stale and agent-written files are removed", async () => {
    const { git, source, svc } = await setup();
    await seed(git, { "specs/old/spec.md": "o", "specs/notes.md": "n" });
    source.files = [file("specs/a.md", "A")];
    must(await svc.export(TARGET));
    expect(await git.readFile(WT, "specs/old/spec.md")).toBeNull();
    expect(await git.readFile(WT, "specs/notes.md")).toBeNull();
    expect(await git.readFile(WT, "specs/a.md")).toBe("A");
  });

  test("files outside specs are untouched", async () => {
    const { git, source, svc } = await setup();
    await seed(git, { "src/app.ts": "code" });
    source.files = [file("specs/a.md")];
    must(await svc.export(TARGET));
    expect(await git.readFile(WT, "src/app.ts")).toBe("code");
  });

  test("empty rendering clears specs", async () => {
    const { git, svc, head } = await setup();
    await seed(git, { "specs/a.md": "a" });
    const sha = must(await svc.export(TARGET));
    expect(sha).toBe(await head());
    expect(await git.readFile(WT, "specs/a.md")).toBeNull();
  });

  test("export commit message and parent", async () => {
    const { git, source, svc, head } = await setup();
    const before = await head();
    source.files = [file("specs/a.md")];
    const sha = must(await svc.export(TARGET));
    expect(sha).toBe(await head());
    const info = must(await git.readCommit(WT, committed(sha)));
    expect(info.message).toBe("docs(specs): export add-login");
    expect(info.parents).toEqual([before]);
  });

  test("dirty change worktree is refused", async () => {
    const { git, bus, source, svc, head } = await setup();
    await seed(git, { "src/a.ts": "a" });
    source.files = [file("specs/a.md")];
    const before = await head();
    await git.writeFile(WT, "src/a.ts", "changed");
    expect(code(await svc.export(TARGET))).toBe("dirty");
    await git.writeFile(WT, "src/a.ts", "a");
    await git.writeFile(WT, "notes.txt", "n");
    expect(code(await svc.export(TARGET))).toBe("dirty");
    expect(await head()).toBe(before);
    expect(bus.published).toHaveLength(0);
  });

  test("excluded files do not block the export", async () => {
    const { git, ws, source, svc } = await setup();
    must(await ws.excludeSkillLinks(REF, [".agents/skills/"]));
    await git.writeFile(WT, ".agents/skills/x/SKILL.md", "s");
    source.files = [file("specs/a.md")];
    expect(code(await svc.export(TARGET))).toBe("ok");
  });

  test("rendered file outside specs is refused", async () => {
    const { git, source, svc, head } = await setup();
    const before = await head();
    source.files = [file("src/x.md"), file("specs/a.md")];
    expect(code(await svc.export(TARGET))).toBe("invalid-name");
    expect(await head()).toBe(before);
    expect(await git.readFile(WT, "specs/a.md")).toBeNull();
  });

  test("re-export without delta changes", async () => {
    const { bus, source, svc, head } = await setup();
    source.files = [file("specs/a.md")];
    const first = must(await svc.export(TARGET));
    expect(first).not.toBeNull();
    expect(must(await svc.export(TARGET))).toBeNull();
    expect(await head()).toBe(committed(first));
    expect(bus.published).toHaveLength(1);
  });

  test("empty rendering of an empty specs folder", async () => {
    const { svc, head } = await setup();
    const before = await head();
    expect(must(await svc.export(TARGET))).toBeNull();
    expect(await head()).toBe(before);
  });
});

describe("SpecsExport event", () => {
  test("event carries the commit", async () => {
    const { bus, source, svc } = await setup();
    source.files = [file("specs/a.md")];
    const sha = must(await svc.export(TARGET));
    const expected: EventOf<"specs.exported"> = {
      id: idOf("event", "event-1"),
      type: "specs.exported",
      occurredAt: NOW,
      projectId: TARGET.projectId,
      payload: { changeId: TARGET.changeId, sha: committed(sha) },
    };
    expect(bus.published).toEqual([expected]);
  });

  test("handler failure does not fail the export", async () => {
    const { bus, source, svc, logger } = await setup();
    bus.subscribe("specs.exported", () => {
      throw new Error("boom");
    });
    source.files = [file("specs/a.md")];
    expect(must(await svc.export(TARGET))).not.toBeNull();
    expect(logger.entries.filter((e) => e.level === "warn")).toHaveLength(1);
  });
});

describe("SpecsExport exportAndPush", () => {
  test("unchanged docs still push", async () => {
    const { git, source, svc, head } = await setup();
    source.files = [file("specs/a.md")];
    must(await svc.export(TARGET));
    const code1 = await seed(git, { "src/new.ts": "n" }, "code");
    const r = must(await svc.exportAndPush(TARGET, { auth: AUTH }));
    expect(r.exported).toBeNull();
    expect(await head()).toBe(code1);
    expect(await remoteBranch(git)).toBe(code1);
  });

  test("export and push publishes the export commit", async () => {
    const { git, source, svc } = await setup();
    source.files = [file("specs/a.md")];
    const r = must(await svc.exportAndPush(TARGET, { auth: AUTH }));
    expect(r.exported).not.toBeNull();
    expect(await remoteBranch(git)).toBe(committed(r.exported));
  });

  test("failed export pushes nothing", async () => {
    const { git, source, svc } = await setup();
    source.files = [file("specs/a.md")];
    await git.writeFile(WT, "notes.txt", "n");
    expect(code(await svc.exportAndPush(TARGET, { auth: AUTH }))).toBe("dirty");
    expect(await remoteBranch(git)).toBeNull();
  });
});

describe("SpecsExport cancellation", () => {
  test("aborted before start", async () => {
    const { source, svc, head } = await setup();
    const before = await head();
    const r = await svc.export(TARGET, { signal: AbortSignal.abort() });
    expect(r.ok ? null : r.error).toEqual({ code: "aborted", message: "export aborted" });
    expect(source.calls).toBe(0);
    expect(await head()).toBe(before);
  });

  test("aborted after render", async () => {
    const { git, source, svc, head } = await setup();
    const before = await head();
    const controller = new AbortController();
    source.files = [file("specs/a.md")];
    source.onRender = () => controller.abort();
    expect(code(await svc.export(TARGET, { signal: controller.signal }))).toBe("aborted");
    expect(await git.readFile(WT, "specs/a.md")).toBeNull();
    expect(await head()).toBe(before);
  });

  test("aborted before push", async () => {
    const controller = new AbortController();
    const { git, source, svc } = await setup((ws) => ({
      push: (ref, opts) => ws.push(ref, opts),
      commitDirectory: async (ref, opts) => {
        const r = await ws.commitDirectory(ref, opts);
        controller.abort();
        return r;
      },
    }));
    source.files = [file("specs/a.md")];
    const r = await svc.exportAndPush(TARGET, { auth: AUTH, signal: controller.signal });
    const sha = await git.resolveRef(WT, "HEAD");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("aborted");
    expect(r.error.details).toEqual({ exported: must(sha) });
    expect(await remoteBranch(git)).toBeNull();
  });
});

describe("SpecsExport observability", () => {
  test("token never logged on export and push", async () => {
    const { source, svc, logger, tracer } = await setup();
    source.files = [file("specs/a.md")];
    must(await svc.exportAndPush(TARGET, { auth: AUTH }));
    const names = tracer.spans.map((s) => s.name);
    expect(names).toContain("specs.exportAndPush");
    expect(names).toContain("specs.export");
    expect(JSON.stringify([logger.entries, tracer.spans])).not.toContain("secret-token");
  });
});
