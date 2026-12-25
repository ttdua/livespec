import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CHANGE, PROJECT, SESSION } from "../testing/builders.ts";
import { changeFact, findingItem, must, setupReviews, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupReviews();
});
afterEach(() => h.dispose());

const at = (path: string) => findingItem({ location: { kind: "file", path } });
const verifier = idOf("session", "verifier-1");
const other = idOf("session", "verifier-2");

async function roundWith(...items: unknown[]) {
  const round = must(await h.open());
  const added = must(await h.service.submitFindings(round.id, items));
  return { round, ids: added.accepted.map((f) => f.id) };
}

describe("submitFindings", () => {
  test("Batch answered per item", async () => {
    const round = must(await h.open());
    const answer = must(
      await h.service.submitFindings(round.id, [
        findingItem({ title: "one" }),
        findingItem({ evidence: "" }),
        findingItem({ title: "three" }),
      ]),
    );
    expect(answer.accepted.map((f) => f.title)).toEqual(["one", "three"]);
    expect(answer.refused).toEqual([
      {
        index: 1,
        code: "invalid-finding",
        issues: [{ path: "evidence", message: expect.any(String) }],
      },
    ]);
    const stored = await h.repo().findingsOfRounds([round.id]);
    expect(stored.map((f) => f.title)).toEqual(["one", "three"]);
    expect(stored[0]).toMatchObject({ roundId: round.id, changeId: CHANGE, itemVersion: 1 });
  });

  test("Paths are normalised and bounded", async () => {
    const round = must(await h.open());
    const answer = must(
      await h.service.submitFindings(round.id, [
        at("./src/a.ts"),
        at("/etc/passwd"),
        at("../x.ts"),
      ]),
    );
    expect(answer.accepted[0]?.location).toEqual({ kind: "file", path: "src/a.ts" });
    expect(answer.refused.map((r) => [r.index, r.issues?.[0]?.path])).toEqual([
      [1, "location.path"],
      [2, "location.path"],
    ]);
  });

  test("findings carry their routing proposal; unit files are read once", async () => {
    const api = idOf("unit", "api");
    h.unitFiles.set(CHANGE, [{ unitId: api, files: ["src/api.ts"] }]);
    const round = must(await h.open());
    const before = h.unitFiles.calls;
    const answer = must(
      await h.service.submitFindings(round.id, [
        at("src/api.ts"),
        findingItem({ category: "lowered-standards", severity: "minor" }),
      ]),
    );
    expect(h.unitFiles.calls - before).toBe(1);
    expect(answer.accepted.map((f) => [f.route, f.severity])).toEqual([
      [{ kind: "reopen-unit", unitId: api }, "major"],
      [{ kind: "fix-here" }, "critical"],
    ]);
  });

  test("a reference location stores its current version; an unresolved one is refused", async () => {
    h.fixEvidence.setRefVersion(PROJECT, "ref:req/r-3", 2);
    const round = must(await h.open());
    const answer = must(
      await h.service.submitFindings(round.id, [
        findingItem({ location: { kind: "reference", ref: "ref:req/r-3" } }),
        findingItem({ location: { kind: "reference", ref: "ref:req/ghost" } }),
      ]),
    );
    expect(answer.accepted[0]?.location).toEqual({
      kind: "reference",
      ref: "ref:req/r-3",
      version: 2,
    });
    expect(answer.refused).toEqual([
      {
        index: 1,
        code: "invalid-finding",
        issues: [{ path: "location.ref", message: expect.any(String) }],
      },
    ]);
  });

  test("Submitting after completion is refused", async () => {
    const round = must(await h.open());
    must(await h.service.completeReview(round.id));
    const answer = await h.service.submitFindings(round.id, [findingItem()]);
    expect(!answer.ok && answer.error.code).toBe("round-not-open");
    const unknown = await h.service.submitFindings(idOf("review", "ghost"), [findingItem()]);
    expect(!unknown.ok && unknown.error.code).toBe("round-not-found");
    expect(await h.repo().findingsOfChange(CHANGE)).toEqual([]);
  });

  test("Write publishes the version", async () => {
    const round = must(await h.open());
    expect(h.versions()).toEqual([1]);
    must(await h.service.submitFindings(round.id, [findingItem()]));
    expect(h.versions()).toEqual([1, 2]);
    expect(await h.repo().version(CHANGE)).toBe(2);
  });

  test("a batch with nothing valid writes nothing", async () => {
    const round = must(await h.open());
    must(await h.service.submitFindings(round.id, [findingItem({ title: "" })]));
    expect(h.versions()).toEqual([1]);
  });

  test("a 50-item batch is one transaction", async () => {
    const round = must(await h.open());
    const items = Array.from({ length: 50 }, (_, i) => findingItem({ title: `f${i}` }));
    const answer = must(await h.service.submitFindings(round.id, items));
    expect(answer.accepted).toHaveLength(50);
    expect(h.versions()).toEqual([1, 2]);
    expect(
      h.tracer.spans.find((s) => s.name === "reviews.submitFindings")?.attributes,
    ).toMatchObject({ "change.id": CHANGE });
  });
});

describe("completeReview", () => {
  test("Unit review event", async () => {
    const form = idOf("unit", "form");
    h.unitFiles.set(CHANGE, [{ unitId: form, files: ["src/form.ts"] }]);
    const round = must(await h.open({ subject: { kind: "unit", unitId: "form" }, persona: "ux" }));
    must(await h.service.submitFindings(round.id, [findingItem(), findingItem()]));
    const done = must(await h.service.completeReview(round.id, "two issues"));
    expect(done).toMatchObject({ state: "completed", summary: "two issues" });
    expect(h.published("review.finished").map((e) => e.payload)).toEqual([
      { changeId: CHANGE, unitId: form, phaseKind: "review", persona: "ux", round: 1, findings: 2 },
    ]);
  });

  test("Whole-change review event", async () => {
    const round = must(await h.open());
    must(await h.service.completeReview(round.id));
    const [event] = h.published("review.finished");
    expect(event?.payload).toEqual({
      changeId: CHANGE,
      phaseKind: "review",
      round: 1,
      findings: 0,
    });
    expect(event && "projectId" in event ? event.projectId : undefined).toBe(PROJECT);
    expect(h.versions()).toEqual([1, 2]);
    expect(must(await h.open()).number).toBe(2);
  });

  test("a completed or unknown round cannot be completed", async () => {
    const round = must(await h.open());
    must(await h.service.completeReview(round.id));
    const again = await h.service.completeReview(round.id);
    expect(!again.ok && again.error.code).toBe("round-not-open");
    const unknown = await h.service.completeReview(idOf("review", "ghost"));
    expect(!unknown.ok && unknown.error.code).toBe("round-not-found");
    expect(h.published("review.finished")).toHaveLength(1);
  });
});

describe("cancelRound", () => {
  test("Round cancelled", async () => {
    const { round, ids } = await roundWith(findingItem());
    h.clock.advance(1_000);
    const before = h.published("reviews.changed").length;
    const cancelled = must(await h.service.cancelRound(round.id, "the reviewer stopped"));
    expect(cancelled).toMatchObject({
      state: "cancelled",
      summary: "the reviewer stopped",
      completedAt: h.clock.now(),
    });
    expect(await h.repo().getRound(round.id)).toEqual(cancelled);
    const finding = await h.repo().getFinding(idOf("finding", String(ids[0])));
    expect(finding?.disposition).toBeUndefined();
    expect(h.versions()).toEqual([1, 2, 3]);
    expect(
      h
        .published("reviews.changed")
        .slice(before)
        .map((e) => e.payload),
    ).toEqual([{ changeId: CHANGE, version: 3 }]);
    expect(h.published("review.finished")).toEqual([]);
    expect(h.tracer.spans.find((s) => s.name === "reviews.cancelRound")?.attributes).toMatchObject({
      "change.id": CHANGE,
    });
  });

  test("Cancelled round is closed for good", async () => {
    const round = must(await h.open());
    must(await h.service.cancelRound(round.id, "stopped"));
    const results = [
      await h.service.submitFindings(round.id, [findingItem()]),
      await h.service.completeReview(round.id),
      await h.service.cancelRound(round.id, "again"),
    ];
    expect(results.map((r) => !r.ok && r.error.code)).toEqual([
      "round-not-open",
      "round-not-open",
      "round-not-open",
    ]);
    expect(await h.repo().getRound(round.id)).toMatchObject({ summary: "stopped" });
    expect(await h.repo().findingsOfChange(CHANGE)).toEqual([]);
  });

  test("an unknown round cannot be cancelled", async () => {
    const unknown = await h.service.cancelRound(idOf("review", "ghost"), "stopped");
    expect(!unknown.ok && unknown.error.code).toBe("round-not-found");
    expect(h.versions()).toEqual([]);
  });
});

describe("submitVerdicts", () => {
  test("Refuted finding stays open", async () => {
    const { ids } = await roundWith(findingItem());
    const answer = must(
      await h.service.submitVerdicts(verifier, [
        { findingId: ids[0], verdict: "refuted", reason: "covered by guard at line 12" },
      ]),
    );
    expect(answer.refused).toEqual([]);
    const f1 = answer.accepted[0];
    expect(f1?.verdicts).toEqual([
      {
        verdict: "refuted",
        reason: "covered by guard at line 12",
        sessionId: verifier,
        at: "2026-12-25T10:00:00.000Z",
      },
    ]);
    expect(f1?.disposition).toBeUndefined();
    expect(f1?.itemVersion).toBe(1);
  });

  test("Finding that could not be checked", async () => {
    const { ids } = await roundWith(findingItem());
    const reason = "the build may not write to gen/";
    const answer = must(
      await h.service.submitVerdicts(verifier, [{ findingId: ids[0], verdict: "unclear", reason }]),
    );
    expect(answer.refused).toEqual([]);
    const stored = await h.repo().getFinding(idOf("finding", String(ids[0])));
    expect(stored?.verdicts.map((v) => [v.verdict, v.reason])).toEqual([["unclear", reason]]);
    expect(stored?.disposition).toBeUndefined();
  });

  test("Verdicts in one batch", async () => {
    const { ids } = await roundWith(findingItem(), findingItem());
    const answer = must(
      await h.service.submitVerdicts(verifier, [
        { findingId: ids[0], verdict: "confirmed", reason: "reproduced" },
        { findingId: ids[1], verdict: "refuted", reason: "not reachable" },
        { findingId: "f9", verdict: "confirmed", reason: "x" },
      ]),
    );
    expect(answer.accepted.map((f) => f.verdicts.at(-1)?.verdict)).toEqual([
      "confirmed",
      "refuted",
    ]);
    expect(answer.refused).toEqual([{ index: 2, code: "finding-not-found" }]);
    const stored = await h.repo().findingsOfChange(CHANGE);
    expect(stored.every((f) => f.disposition === undefined)).toBe(true);
    expect(h.versions()).toEqual([1, 2, 3]);
  });

  test("a batch spanning two changes bumps each change once", async () => {
    const second = idOf("change", "c9");
    h.changes.set(changeFact({ id: second, name: "other" }));
    h.heads.setHead(second, "def2");
    const first = await roundWith(findingItem());
    const round = must(await h.open({ changeId: second }));
    const added = must(await h.service.submitFindings(round.id, [findingItem()]));
    const before = h.published("reviews.changed").length;
    const answer = must(
      await h.service.submitVerdicts(verifier, [
        { findingId: first.ids[0], verdict: "confirmed", reason: "a" },
        { findingId: added.accepted[0]?.id, verdict: "confirmed", reason: "b" },
      ]),
    );
    expect(answer.accepted).toHaveLength(2);
    const events = h.published("reviews.changed").slice(before);
    expect(events.map((e) => e.payload)).toEqual([
      { changeId: CHANGE, version: h.versions().at(-1) },
      { changeId: second, version: h.versions(second).at(-1) },
    ]);
    expect(h.versions()).toEqual([1, 2, 3]);
    expect(h.versions(second)).toEqual([1, 2, 3]);
  });

  test("Later verdict replaces the earlier one", async () => {
    const { ids } = await roundWith(findingItem());
    const findingId = ids[0];
    must(
      await h.service.submitVerdicts(verifier, [{ findingId, verdict: "refuted", reason: "a" }]),
    );
    must(await h.service.submitVerdicts(other, [{ findingId, verdict: "confirmed", reason: "b" }]));
    const f1 = await h.repo().getFinding(idOf("finding", String(findingId)));
    expect(f1?.verdicts.map((v) => [v.verdict, v.sessionId])).toEqual([
      ["refuted", verifier],
      ["confirmed", other],
    ]);
  });

  test("bad verdict items are refused alone", async () => {
    const { ids } = await roundWith(findingItem(), findingItem());
    must(
      await h.service.closeFindings(CHANGE, [
        { findingId: ids[1], kind: "rejected", reason: "dup" },
      ]),
    );
    const answer = must(
      await h.service.submitVerdicts(verifier, [
        { findingId: ids[0], verdict: "confirmed", reason: "" },
        { findingId: ids[0], verdict: "maybe", reason: "x" },
        { findingId: ids[1], verdict: "confirmed", reason: "x" },
        { findingId: ids[0], verdict: "confirmed", reason: "ok" },
      ]),
    );
    expect(answer.refused).toEqual([
      { index: 0, code: "invalid-verdict" },
      { index: 1, code: "invalid-verdict" },
      { index: 2, code: "finding-closed" },
    ]);
    expect(answer.accepted).toHaveLength(1);
  });
});

describe("rebutFindings", () => {
  test("Rebuttal is evidence only", async () => {
    const { ids } = await roundWith(findingItem());
    const answer = must(
      await h.service.rebutFindings(CHANGE, [
        { findingId: ids[0], evidence: "the guard exists" },
        { findingId: "f2", evidence: "x" },
        { findingId: ids[0], evidence: "" },
      ]),
    );
    expect(answer.accepted[0]?.rebuttals).toEqual([
      { evidence: "the guard exists", at: "2026-12-25T10:00:00.000Z" },
    ]);
    expect(answer.accepted[0]?.disposition).toBeUndefined();
    expect(answer.refused).toEqual([
      { index: 1, code: "finding-not-found" },
      { index: 2, code: "invalid-rebuttal" },
    ]);
    expect(h.versions()).toEqual([1, 2, 3]);
  });

  test("a finding of another change is not found; a closed one is refused", async () => {
    const { ids } = await roundWith(findingItem());
    const elsewhere = await h.service.rebutFindings(idOf("change", "c9"), [
      { findingId: ids[0], evidence: "x" },
    ]);
    expect(must(elsewhere).refused).toEqual([{ index: 0, code: "finding-not-found" }]);
    must(
      await h.service.closeFindings(CHANGE, [{ findingId: ids[0], kind: "rejected", reason: "r" }]),
    );
    const closed = must(
      await h.service.rebutFindings(CHANGE, [{ findingId: ids[0], evidence: "x" }]),
    );
    expect(closed.refused).toEqual([{ index: 0, code: "finding-closed" }]);
  });
});

test("reviewer session is the one given", async () => {
  expect(must(await h.open()).reviewerSession).toBe(SESSION);
});

describe("input limits", () => {
  const codeOf = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);
  const many = (n: number, make: (i: number) => unknown) =>
    Array.from({ length: n }, (_, i) => make(i));

  test("Oversized batch is refused", async () => {
    const round = must(await h.open());
    const refused = await h.service.submitFindings(
      round.id,
      many(101, () => findingItem()),
    );
    expect(codeOf(refused)).toBe("batch-too-large");
    expect(await h.repo().findingsOfRounds([round.id])).toEqual([]);
    const full = must(
      await h.service.submitFindings(
        round.id,
        many(100, () => findingItem()),
      ),
    );
    expect(full.accepted).toHaveLength(100);
  });

  test("Oversized and unsafe fields are refused per item", async () => {
    const round = must(await h.open());
    const answer = must(
      await h.service.submitFindings(round.id, [
        findingItem({ title: "t".repeat(301) }),
        at("src\\a.ts"),
        at("src//a.ts"),
        at("src/\0a.ts"),
        at(`${"a".repeat(1_000)}/b.ts`),
        findingItem({ evidence: "e".repeat(20_001) }),
        findingItem({ fix: "f".repeat(20_001) }),
        findingItem({ title: "t".repeat(300), evidence: "e".repeat(20_000) }),
      ]),
    );
    expect(answer.accepted).toHaveLength(1);
    expect(answer.refused.map((r) => [r.index, r.issues?.[0]?.path])).toEqual([
      [0, "title"],
      [1, "location.path"],
      [2, "location.path"],
      [3, "location.path"],
      [4, "location.path"],
      [5, "evidence"],
      [6, "fix"],
    ]);
  });

  test("verdicts and rebuttals: batch cap and field caps", async () => {
    const { ids } = await roundWith(findingItem());
    const verdict = (reason: string) => ({ findingId: ids[0], verdict: "confirmed", reason });
    expect(
      codeOf(
        await h.service.submitVerdicts(
          verifier,
          many(101, () => verdict("x")),
        ),
      ),
    ).toBe("batch-too-large");
    const v = must(
      await h.service.submitVerdicts(verifier, [verdict("r".repeat(20_001)), verdict("ok")]),
    );
    expect(v.refused).toEqual([
      {
        index: 0,
        code: "invalid-verdict",
        issues: [{ path: "reason", message: expect.any(String) }],
      },
    ]);
    const rebut = (evidence: string) => ({ findingId: ids[0], evidence });
    expect(
      codeOf(
        await h.service.rebutFindings(
          CHANGE,
          many(101, () => rebut("x")),
        ),
      ),
    ).toBe("batch-too-large");
    const r = must(await h.service.rebutFindings(CHANGE, [rebut("e".repeat(20_001)), rebut("ok")]));
    expect(r.refused).toEqual([
      {
        index: 0,
        code: "invalid-rebuttal",
        issues: [{ path: "evidence", message: expect.any(String) }],
      },
    ]);
  });
});
