import { idOf, type ChangeId, type DocId, type ProjectId } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import { createDurableDocs, type DurableDocs } from "@livespec/durable-docs";
import { InMemoryDocsRepository, fixedSpecConcurrency } from "@livespec/durable-docs/testing";
import { createSpecsService } from "../../../apps/web/src/lib/features/specs/server/specs.service.ts";

export const P: ProjectId = idOf("project", "p1");
export const SEED: ChangeId = idOf("change", "seed");
export const TIGHTEN: ChangeId = idOf("change", "tighten");

export type Calls = Record<string, number>;

/** Real durable docs over the in-memory repository, counting every read. */
export function setup() {
  const bus = new InMemoryEventBus();
  const clock = new ManualClock(new Date("2026-12-07T00:00:00Z"));
  const docs: DurableDocs = createDurableDocs({
    repo: new InMemoryDocsRepository(),
    concurrency: fixedSpecConcurrency("lock"),
    clock,
    ids: new SequentialIdGenerator(),
    logger: noopLogger,
    tracer: noopTracer,
    bus,
  });
  const calls: Calls = {};
  const count =
    <A extends unknown[], R>(name: string, fn: (...a: A) => Promise<R>) =>
    async (...a: A): Promise<R> => {
      calls[name] = (calls[name] ?? 0) + 1;
      return fn(...a);
    };
  const names = new Map<ChangeId, string>([
    [SEED, "seed-docs"],
    [TIGHTEN, "tighten-limits"],
  ]);
  const service = createSpecsService({
    docs: {
      living: count("living", (p) => docs.living(p)),
      locks: count("locks", (p) => docs.locks(p)),
      openDeltas: count("openDeltas", (p) => docs.openDeltas(p)),
      histories: count("histories", (p, ids) => docs.histories(p, ids)),
    },
    names: { names: count("names", async () => names) },
  });
  const must = <T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value;
  };
  const write = async (w: Parameters<DurableDocs["writeDelta"]>[0]): Promise<DocId> =>
    must(await docs.writeDelta(w)).itemId;
  return { bus, clock, docs, service, calls, write, must };
}

// oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
export const scenario = { name: "Over cap", when: ["a client exceeds"], then: ["it is refused"] };

/** Seeds a capability with `n` requirements, applied by change `seed`; returns their ids. */
export async function seedCapability(s: ReturnType<typeof setup>, n: number, name = "rate-limit") {
  const cap = await s.write({
    projectId: P,
    changeId: SEED,
    op: "add",
    kind: "capability",
    content: { name, purpose: "Caps requests.", paths: ["src/limits/**"] },
  });
  const reqs: DocId[] = [];
  for (let i = 0; i < n; i++) {
    reqs.push(
      await s.write({
        projectId: P,
        changeId: SEED,
        op: "add",
        kind: "requirement",
        content: {
          capabilityId: cap,
          name: `Req ${i + 1}`,
          text: "It SHALL.",
          scenarios: [scenario],
        },
      }),
    );
  }
  s.must(await s.docs.applyOnMerge(P, SEED));
  for (const k of Object.keys(s.calls)) delete s.calls[k];
  return { cap, reqs };
}
