import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import {
  changeRelated,
  keyedItems,
  keyedReferences,
  sessionRelated,
  shapingRelated,
  type RelatedGroup,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";
import {
  at,
  changeId,
  enter,
  factsOf,
  requestOf,
  roundOf,
  sessionOf,
  shapingId,
  shapingOf,
  started,
  stepsOf,
  unitOf,
} from "./support.ts";

const itemsOf = (groups: readonly RelatedGroup[], label: string) =>
  (groups.find((g) => g.label === label)?.items ?? []).map((i) =>
    i.kind === "dialog" ? [i.title, i.state, i.note] : [i.label, i.note],
  );
const issue = (n: number) => formatReference({ kind: "issue", id: String(n), version: 1 });
const listed = (id: string, dependsOn: readonly string[] = []) => ({
  id: idOf("change", id),
  name: id,
  dependsOn: dependsOn.map((d) => idOf("change", d)),
  status: { status: "running" as const, reasons: [] },
});
const CHANGE_GROUPS = [
  "Spec delta",
  "Units",
  "Requests",
  "Review",
  "Sessions",
  "Origin",
  "Dependencies",
];
const SHAPING_GROUPS = ["Sources", "Related issues", "Findings", "Sessions", "Changes"];

test("Related items are grouped", () => {
  const answer = { optionId: "a", notes: "", at: at(3) };
  const groups = changeRelated({
    facts: factsOf(started("build"), stepsOf(enter("build")), {
      change: { dependsOn: [idOf("change", "base")] },
      units: [unitOf("u2", "form", { position: 2, dropped: true }), unitOf("u1", "api")],
      rounds: [roundOf("r1", 3)],
      requests: [
        requestOf("q1", 1, { ask: "answered", state: "answered", answer }),
        requestOf("q2", 4, { ask: "open" }),
        requestOf("q3", 5, { ask: "withdrawn", state: "withdrawn" }),
      ],
    }),
    sessions: [
      sessionOf("s1", { state: "closed" }),
      sessionOf("s2", { createdAt: at(2), held: true }),
    ],
    surveys: [],
    delta: [],
    living: [],
    shaping: { id: shapingId, title: "Rate limits", status: "approved" },
    issues: [12],
    changes: [listed("per-ip-cap", ["base"]), listed("base"), listed("ui", ["per-ip-cap"])],
  });
  expect(groups.map((g) => g.label)).toEqual(CHANGE_GROUPS);
  expect(itemsOf(groups, "Units")).toEqual([
    ["api", "ready", undefined],
    ["form", "dropped", undefined],
  ]);
  expect(itemsOf(groups, "Requests").map(([ask]) => ask)).toEqual([
    "open",
    "withdrawn",
    "answered",
  ]);
  expect(itemsOf(groups, "Review")).toEqual([["Review", "clean", undefined]]);
  expect(itemsOf(groups, "Sessions")).toEqual([
    ["main", "idle", "Waits for your message"],
    ["main", "closed", undefined],
  ]);
  expect(itemsOf(groups, "Origin")).toEqual([
    ["Rate limits", "approved", undefined],
    ["#12", undefined],
  ]);
  expect(itemsOf(groups, "Dependencies")).toEqual([
    ["base", "running", "This change depends on it"],
    ["ui", "running", "Depends on this change"],
  ]);
  const origin = groups.find((g) => g.id === "origin")?.items;
  expect(origin).toMatchObject([
    { kind: "dialog", ref: { kind: "shaping", id: shapingId } },
    { kind: "reference", ref: issue(12) },
  ]);
});

test("empty groups are kept", () => {
  const change = changeRelated({
    facts: factsOf({ stage: "not-started" }, []),
    sessions: [],
    surveys: [],
    delta: [],
    living: [],
    shaping: undefined,
    issues: [],
    changes: [],
  });
  const shaping = shapingRelated({ detail: shapingOf(), sessions: [], surveys: [], changes: [] });
  expect(change.map((g) => [g.label, g.items.length])).toEqual(CHANGE_GROUPS.map((l) => [l, 0]));
  expect(shaping.map((g) => [g.label, g.items.length])).toEqual(SHAPING_GROUPS.map((l) => [l, 0]));
});

test("the related items of a Shaping", () => {
  const outcome = {
    created: [{ id: changeId, name: "login-hardening", index: 0 }],
    amended: [{ id: idOf("change", "gone"), name: "old" }],
  };
  const groups = shapingRelated({
    detail: shapingOf({
      state: { stage: "approved", activatedAt: at(0), closedAt: at(9), outcome },
      sources: [
        { kind: "issue", number: 12, version: "1", title: "Old title" },
        { kind: "issue", number: 12, version: "2", title: "Cap requests" },
        { kind: "message", messageId: "m1", version: "1" },
        { kind: "reference", ref: "change/per-ip-cap", version: "3" },
        { kind: "reference", ref: "change/c9", version: "3" },
        { kind: "reference", ref: "requirement/d1", version: "2" },
        { kind: "reference", ref: "pull-request/30", version: "1" },
        { kind: "reference", ref: "requirement/d2", version: "x" },
        { kind: "reference", ref: "notes on limits", version: "x" },
      ],
      related: [{ number: 13, title: "Bursts", state: "open", reason: "same limiter" }],
      findings: [
        {
          seq: 1,
          claim: "No cap",
          status: "confirmed",
          evidence: [{ kind: "file", path: "src/limits/check.ts", line: 12 }],
          round: 1,
          recordedAt: at(1),
        },
      ],
    }),
    sessions: [sessionOf("s1", { role: "shaping", state: "running" })],
    surveys: [],
    changes: [listed("per-ip-cap")],
  });
  expect(itemsOf(groups, "Sources")).toEqual([
    ["#12 Cap requests", undefined],
    ["Chat message", "", undefined],
    ["per-ip-cap", undefined],
    ["Change", undefined],
    ["Requirement", undefined],
    ["#30", undefined],
    ["Requirement", undefined],
    ["notes on limits", "", undefined],
  ]);
  expect(itemsOf(groups, "Related issues")).toEqual([["#13 Bursts", "same limiter"]]);
  expect(itemsOf(groups, "Findings")).toEqual([["No cap", "confirmed", "src/limits/check.ts:12"]]);
  expect(itemsOf(groups, "Sessions")).toEqual([["shaping", "running", undefined]]);
  expect(itemsOf(groups, "Changes")).toEqual([
    ["login-hardening", "running", "Created"],
    ["old", "", "Adjusted"],
  ]);
});

test("a session names the item it works for", () => {
  const ref = { kind: "shaping", id: "sh1" } as const;
  expect(sessionRelated({ ref, title: "Rate limits", state: "queued" })).toEqual([
    {
      id: "subject",
      label: "Shaping",
      items: [{ kind: "dialog", ref, title: "Rate limits", state: "queued" }],
    },
  ]);
});

test("a related item keeps its key when others are added, also when listed twice", () => {
  const item = (id: string, state = "idle") =>
    ({ kind: "dialog", ref: { kind: "session", id }, title: id, state }) as const;
  const keys = (items: Parameters<typeof keyedItems>[0]) => keyedItems(items).map((k) => k.key);
  const [first] = keys([item("s1")]);
  expect(keys([item("s2"), item("s1", "running")])[1]).toBe(first);
  const added = { kind: "reference", label: "Product (add)" } as const;
  expect(new Set(keys([item("s1"), item("s1"), added, added])).size).toBe(4);
});

test("a reference keeps its key when others are added, one without a reference by its label", () => {
  const base = { label: "base", ref: "ref:change/base@1" };
  const added = { label: "Cap (add)" };
  const keys = (items: Parameters<typeof keyedReferences>[0]) =>
    keyedReferences(items).map((k) => k.key);
  expect(keys([added, base])).toEqual([...keys([added]), ...keys([base])]);
  expect(new Set(keys([added, added, base, base])).size).toBe(4);
});
