import type { ChangeId, ProjectId, ShapingId } from "@livespec/contracts";
import { latestSources } from "../../src/domain/context.ts";
import type {
  Finding,
  RelatedIssue,
  Shaping,
  ShapingSource,
  ShapingStep,
} from "../../src/domain/shaping.ts";
import type { FindingCounts, ShapingRepository, StoredSource } from "../../src/server/ports.ts";

const byOpened = (a: Shaping, b: Shaping) =>
  a.openedAt.getTime() - b.openedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** One shared in-memory state; the returned factory ignores its executor. */
export function inMemoryShapingRepositories(): () => ShapingRepository {
  const shapings = new Map<ShapingId, Shaping>();
  const keys = new Map<string, ShapingId>();
  const sources = new Map<ShapingId, StoredSource[]>();
  const related = new Map<ShapingId, RelatedIssue[]>();
  const findings = new Map<ShapingId, Finding[]>();
  const steps = new Map<ShapingId, ShapingStep[]>();
  const boards = new Map<ProjectId, number>();
  const changeIssues = new Map<ProjectId, Map<ChangeId, Set<number>>>();
  const keyOf = (projectId: ProjectId, key: string) => `${projectId}\u0000${key}`;
  const push = <V>(m: Map<ShapingId, V[]>, id: ShapingId, rows: readonly V[]) =>
    m.set(id, [...(m.get(id) ?? []), ...rows]);
  const strip = ({ seq: _s, addedAt: _a, ...source }: StoredSource): ShapingSource => source;

  const repo: ShapingRepository = {
    async get(id) {
      return shapings.get(id);
    },
    async byKey(projectId, key) {
      const id = keys.get(keyOf(projectId, key));
      return id === undefined ? undefined : shapings.get(id);
    },
    async byProject(projectId) {
      return [...shapings.values()].filter((s) => s.projectId === projectId).toSorted(byOpened);
    },
    async countActive() {
      return [...shapings.values()].filter((s) => s.state.stage === "active").length;
    },
    async queuedOldestFirst(limit) {
      return [...shapings.values()]
        .filter((s) => s.state.stage === "queued")
        .toSorted(byOpened)
        .slice(0, Math.max(limit, 0));
    },
    async insert(shaping, added, key) {
      if (shapings.has(shaping.id)) throw new Error(`duplicate shaping id ${shaping.id}`);
      if (key !== undefined && keys.has(keyOf(shaping.projectId, key))) {
        throw new Error(`duplicate idempotency key ${key}`);
      }
      shapings.set(shaping.id, shaping);
      if (key !== undefined) keys.set(keyOf(shaping.projectId, key), shaping.id);
      push(sources, shaping.id, added);
    },
    async save(shaping, expectedVersion) {
      const stored = shapings.get(shaping.id);
      if (stored === undefined || stored.version !== expectedVersion) return false;
      shapings.set(shaping.id, shaping);
      return true;
    },
    async addSources(rows) {
      for (const { shapingId, ...row } of rows) push(sources, shapingId, [row]);
    },
    async sources(id) {
      return (sources.get(id) ?? []).toSorted((a, b) => a.seq - b.seq);
    },
    async sourcesOf(ids) {
      const out = new Map<ShapingId, readonly ShapingSource[]>();
      for (const id of ids) {
        const rows = await repo.sources(id);
        if (rows.length > 0) out.set(id, latestSources(rows.map(strip)));
      }
      return out;
    },
    async putRelated(id, rows) {
      const kept = new Map((related.get(id) ?? []).map((r) => [r.number, r]));
      for (const r of rows) kept.set(r.number, r);
      related.set(id, [...kept.values()]);
    },
    async related(id) {
      return (related.get(id) ?? []).toSorted((a, b) => a.number - b.number);
    },
    async relatedCounts(ids) {
      const out = new Map<ShapingId, number>();
      for (const id of ids) {
        const n = related.get(id)?.length ?? 0;
        if (n > 0) out.set(id, n);
      }
      return out;
    },
    async addFindings(rows) {
      for (const { shapingId, ...row } of rows) push(findings, shapingId, [row]);
    },
    async findings(id) {
      return (findings.get(id) ?? []).toSorted((a, b) => a.seq - b.seq);
    },
    async findingCounts(ids) {
      const out = new Map<ShapingId, FindingCounts>();
      for (const id of ids) {
        const all = findings.get(id) ?? [];
        if (all.length === 0) continue;
        const count = (status: Finding["status"]) => all.filter((f) => f.status === status).length;
        out.set(id, {
          confirmed: count("confirmed"),
          refuted: count("refuted"),
          unclear: count("unclear"),
        });
      }
      return out;
    },
    async appendSteps(rows) {
      for (const row of rows) {
        if ((steps.get(row.shapingId) ?? []).some((s) => s.seq === row.seq)) {
          throw new Error(`duplicate step ${row.shapingId}#${row.seq}`);
        }
        push(steps, row.shapingId, [row]);
      }
    },
    async timeline(id) {
      return (steps.get(id) ?? []).toSorted((a, b) => a.seq - b.seq);
    },
    async addChangeIssues(projectId, issues) {
      const per = changeIssues.get(projectId) ?? new Map<ChangeId, Set<number>>();
      for (const [change, numbers] of issues) {
        per.set(change, new Set([...(per.get(change) ?? []), ...numbers]));
      }
      changeIssues.set(projectId, per);
    },
    async changeIssues(projectId) {
      const per = changeIssues.get(projectId) ?? new Map<ChangeId, Set<number>>();
      return new Map(
        [...per]
          .filter(([, set]) => set.size > 0)
          .map(([change, set]) => [change, [...set].toSorted((a, b) => a - b)]),
      );
    },
    async bumpVersion(projectId) {
      const next = (boards.get(projectId) ?? 0) + 1;
      boards.set(projectId, next);
      return next;
    },
    async version(projectId) {
      return boards.get(projectId) ?? 0;
    },
  };
  return () => repo;
}
