import { expect, test } from "bun:test";
import { idOf, type BusEvent } from "@livespec/contracts";
import { createSpecDialogSources } from "../../../apps/web/src/lib/features/specs/server/doc-item-source.ts";
import { formatSpecDialogId } from "../../../apps/web/src/lib/features/specs/domain.ts";
import { P, scenario, TIGHTEN, SEED, seedCapability, setup } from "./support.ts";

function build() {
  const s = setup();
  return { s, sources: createSpecDialogSources(s.service, s.bus) };
}

async function seedAll(s: ReturnType<typeof setup>) {
  const { cap, reqs } = await seedCapability(s, 2);
  const add = (kind: string, content: unknown) =>
    s.write({ projectId: P, changeId: idOf("change", "more"), op: "add", kind, content });
  const product = await add("product", { text: "A product." });
  const constraints = await add("constraints", { text: "Limits." });
  const term = await add("glossary-term", { term: "Cap", definition: "A limit." });
  const decision = await add("decision", {
    title: "Use SQLite",
    body: "B",
    status: "accepted",
    supersededBy: null,
  });
  s.must(await s.docs.applyOnMerge(P, idOf("change", "more")));
  return { cap, reqs, product, constraints, term, decision };
}

test("has the six kinds", () => {
  expect([...build().sources.keys()].toSorted()).toEqual([
    "spec-capability",
    "spec-constraints",
    "spec-decision",
    "spec-product",
    "spec-requirement",
    "spec-term",
  ]);
});

test("titles per kind", async () => {
  const { s, sources } = build();
  const ids = await seedAll(s);
  const title = async (kind: string, doc: typeof ids.cap) =>
    (await sources.get(kind)?.load(formatSpecDialogId(P, doc)))?.title;
  expect(await title("spec-capability", ids.cap)).toBe("rate-limit");
  expect(await title("spec-requirement", ids.reqs[0]!)).toBe("Req 1");
  expect(await title("spec-product", ids.product)).toBe("Product");
  expect(await title("spec-constraints", ids.constraints)).toBe("Constraints");
  expect(await title("spec-term", ids.term)).toBe("Cap");
  expect(await title("spec-decision", ids.decision)).toBe("1. Use SQLite");
});

test("malformed id, other kind and missing doc load null", async () => {
  const { s, sources } = build();
  const { cap } = await seedCapability(s, 1);
  expect(await sources.get("spec-capability")?.load("nonsense")).toBeNull();
  expect(await sources.get("spec-term")?.load(formatSpecDialogId(P, cap))).toBeNull();
  expect(
    await sources.get("spec-term")?.load(formatSpecDialogId(P, idOf("doc", "gone"))),
  ).toBeNull();
});

test("version changes with the item, a related item and a badge", async () => {
  const { s, sources } = build();
  const { cap, reqs } = await seedCapability(s, 2);
  const capId = formatSpecDialogId(P, cap);
  const reqId = formatSpecDialogId(P, reqs[0]!);
  const v = async (kind: string, id: string) => (await sources.get(kind)?.load(id))?.version;
  const [c0, r0] = [await v("spec-capability", capId), await v("spec-requirement", reqId)];
  // a badge on the requirement changes the requirement's and the capability's version
  await s.write({
    projectId: P,
    changeId: TIGHTEN,
    op: "change",
    itemId: reqs[0]!,
    content: {
      capabilityId: cap,
      name: "Req 1",
      text: "It SHALL more.",
      scenarios: [scenario],
    },
  });
  const [c1, r1] = [await v("spec-capability", capId), await v("spec-requirement", reqId)];
  expect(r1).not.toBe(r0);
  expect(c1).not.toBe(c0);
  // applying bumps the item version
  s.must(await s.docs.applyOnMerge(P, TIGHTEN));
  expect(await v("spec-requirement", reqId)).not.toBe(r1);
  // unrelated change leaves a stable version
  expect(await v("spec-requirement", reqId)).toBe(await v("spec-requirement", reqId));
});

test("watch fires for its project's doc events only and unsubscribes", async () => {
  const { s, sources } = build();
  const { cap } = await seedCapability(s, 1);
  let fired = 0;
  const off = sources.get("spec-capability")!.watch(formatSpecDialogId(P, cap), () => fired++);
  const base = { occurredAt: new Date(0) };
  const events = (projectId: typeof P): BusEvent[] => [
    {
      ...base,
      id: idOf("event", "e1"),
      type: "doc.delta-changed",
      projectId,
      payload: { changeId: SEED, itemIds: [cap] },
    },
    {
      ...base,
      id: idOf("event", "e2"),
      type: "doc.locks-changed",
      projectId,
      payload: { changeId: SEED },
    },
    {
      ...base,
      id: idOf("event", "e3"),
      type: "doc.version-created",
      projectId,
      payload: { docId: cap, version: 1 },
    },
  ];
  const event = (projectId: typeof P, index: number) =>
    s.bus.publish(events(projectId).slice(index, index + 1));
  await event(P, 0);
  await event(P, 1);
  await event(P, 2);
  expect(fired).toBe(3);
  await event(idOf("project", "other"), 0);
  expect(fired).toBe(3);
  off();
  await event(P, 0);
  expect(fired).toBe(3);
  expect(sources.get("spec-term")?.watch("bad", () => fired++)()).toBeUndefined();
});
