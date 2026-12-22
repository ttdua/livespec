import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ManualClock, noopLogger, noopTracer } from "@livespec/contracts/fakes";
import type { LogFields, Logger, Span, SpanAttributes, Tracer } from "@livespec/contracts";
import { idOf, ok } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import { fsSkillLinks } from "../../src/adapters/skill-links.ts";
import { createMaterialiser } from "../../src/adapters/materialiser.ts";
import { makeWritable } from "../../src/adapters/fs-util.ts";
import { createSourceFetcher } from "../../src/adapters/fetch/index.ts";
import { bunSkillCodec } from "../../src/adapters/codec.ts";
import { emptyPackSkills, InMemoryPackSkills } from "../fakes/pack-skills.ts";
import { StaticSkillScanner } from "../fakes/skill-scanner.ts";
import { skillsMigrations } from "../../src/store/migrations.ts";
import type { SkillsTables } from "../../src/store/schema.ts";
import type { LinkExcludes, PackSkills } from "../../src/ports.ts";
import type { PrepareRequest } from "../../src/domain/values.ts";
import type { SkillLibraryDeps } from "../../src/server/deps.ts";
import { createSkillLibrary, type SkillLibrary } from "../../src/server/skill-library.ts";

export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };
export type RecordedLog = { level: string; msg: string; fields?: LogFields };

export function recordingTracer(): Tracer & { spans: RecordedSpan[]; errors: unknown[] } {
  const spans: RecordedSpan[] = [];
  const errors: unknown[] = [];
  return {
    spans,
    errors,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: (e) => {
          errors.push(e);
        },
      });
    },
  };
}

export function recordingLogger(): Logger & { logs: RecordedLog[] } {
  const logs: RecordedLog[] = [];
  const at =
    (level: string) =>
    (msg: string, fields?: LogFields): void => {
      logs.push({ level, msg, ...(fields === undefined ? {} : { fields }) });
    };
  const logger: Logger & { logs: RecordedLog[] } = {
    ...noopLogger,
    logs,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}

export const okExcludes: LinkExcludes = { add: async () => ok(undefined) };

type Db = OutboxTables & SkillsTables;
export type BuiltLibrary = {
  readonly library: SkillLibrary;
  readonly deps: SkillLibraryDeps;
  readonly store: TestStore<Db>;
  readonly root: string;
  readonly clock: ManualClock;
  /** Removes the temp root (made writable first) and closes the store when this build owns it. */
  dispose(): Promise<void>;
};

/**
 * A library on a temp store and a temp root with the real folder fetcher, links and materialiser.
 * Pass `store` and `root` of an earlier build to rebuild the service on the same data.
 */
export async function buildLibrary(
  overrides: Partial<SkillLibraryDeps> & { store?: TestStore<Db>; root?: string } = {},
): Promise<BuiltLibrary> {
  const { store: sharedStore, root: sharedRoot, ...depOverrides } = overrides;
  const store = sharedStore ?? (await createTestStore<Db>({ modules: [skillsMigrations] }));
  const root = sharedRoot ?? (await mkdtemp(join(tmpdir(), "skills-svc-")));
  const clock = new ManualClock(new Date("2026-12-11T10:00:00Z"));
  const deps: SkillLibraryDeps = {
    db: store.db,
    fetcher: createSourceFetcher(),
    materialiser: createMaterialiser(join(root, "skills")),
    links: fsSkillLinks(join(root, "skills")),
    excludes: okExcludes,
    scanner: new StaticSkillScanner([]),
    pack: emptyPackSkills,
    codec: bunSkillCodec,
    clock,
    logger: noopLogger,
    tracer: noopTracer,
    ...depOverrides,
  };
  return {
    library: createSkillLibrary(deps),
    deps,
    store,
    root,
    clock,
    async dispose() {
      if (sharedRoot === undefined) {
        await makeWritable(root);
        await rm(root, { recursive: true, force: true });
      }
      if (sharedStore === undefined) await store.dispose();
    },
  };
}

/** Writes `files` (relative path → text) into a fresh temp folder; remove it with `rm`. */
export async function tempFolder(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "skills-src-"));
  await writeFolder(dir, files);
  return dir;
}

export async function writeFolder(dir: string, files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
  }
}

export const sessionId = (n: string) => idOf("session", n);
export const projectId = (n: string) => idOf("project", n);
export const agentId = (n: string) => idOf("agent", n);

/** A request with defaults; override any field. */
export function request(over: Partial<PrepareRequest> = {}): PrepareRequest {
  return {
    sessionId: sessionId("s1"),
    projectId: projectId("p1"),
    agentId: agentId("ag"),
    role: "implementer",
    delivery: "flag",
    ...over,
  };
}

/** Imports a folder of skills (name → description) through the library; returns its path. */
export async function importSkills(
  library: SkillLibrary,
  files: Record<string, string>,
): Promise<string> {
  const path = await tempFolder(files);
  const r = await library.importSource({ kind: "folder", path });
  if (!r.ok) throw new Error(`import failed: ${r.error.code}`);
  return path;
}

/** A pack that records its calls. */
export function recordingPack(
  packs: ConstructorParameters<typeof InMemoryPackSkills>[0],
): PackSkills & { calls: Parameters<PackSkills["skillsFor"]>[0][] } {
  const inner = new InMemoryPackSkills(packs);
  const calls: Parameters<PackSkills["skillsFor"]>[0][] = [];
  return {
    calls,
    skillsFor: (q) => {
      calls.push(q);
      return inner.skillsFor(q);
    },
  };
}
