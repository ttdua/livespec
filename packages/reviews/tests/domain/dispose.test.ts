import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { findingOf, roundOf, PROJECT, CHANGE } from "../testing/builders.ts";
import type { ChangeFact } from "../../src/domain/change-fact.ts";
import { decideDisposition, type DispositionFacts } from "../../src/domain/dispose.ts";

const finding = findingOf("f1", roundOf("r1"));
const refFinding = findingOf("f2", roundOf("r1"), {
  location: { kind: "reference", ref: "ref:req/r-3", version: 2 },
});
const target = (patch: Partial<ChangeFact> = {}): ChangeFact => ({
  id: idOf("change", "c9"),
  projectId: PROJECT,
  name: "c9",
  stage: "started",
  status: "active",
  priority: "normal",
  ...patch,
});
const facts = (patch: Partial<DispositionFacts> = {}): DispositionFacts => ({
  at: "2026-01-01T00:00:00Z",
  originProjectId: PROJECT,
  originChangeId: CHANGE,
  answeredUnrecorded: false,
  ...patch,
});
const code = (r: ReturnType<typeof decideDisposition>) => (r.ok ? "ok" : r.error);
const move = (changeId = "c9") => ({ kind: "moved-to-change", changeId, reason: "r" });
const pending = findingOf("f3", roundOf("r1"), {
  decisions: [
    {
      n: 1,
      requestId: idOf("request", "q1"),
      reason: "",
      changeName: "",
      shapingTitle: "",
      state: "pending",
    },
  ],
});

describe("decideDisposition", () => {
  test("lookup refusals", () => {
    expect(code(decideDisposition(undefined, {}, facts()))).toBe("finding-not-found");
    const closed = {
      ...finding,
      disposition: { kind: "rejected", reason: "x", by: "agent", at: "" },
    } as const;
    expect(code(decideDisposition(closed, { kind: "rejected", reason: "r" }, facts()))).toBe(
      "finding-closed",
    );
  });
  test("user-only dispositions come before validity", () => {
    expect(code(decideDisposition(finding, { kind: "new-change" }, facts()))).toBe(
      "user-decision-required",
    );
    expect(code(decideDisposition(finding, { kind: "needs-shaping" }, facts()))).toBe(
      "user-decision-required",
    );
  });
  test("invalid dispositions", () => {
    expect(code(decideDisposition(finding, { kind: "rejected", reason: " " }, facts()))).toBe(
      "invalid-disposition",
    );
    expect(code(decideDisposition(finding, { kind: "fixed" }, facts()))).toBe(
      "invalid-disposition",
    );
    expect(code(decideDisposition(finding, { kind: "nope" }, facts()))).toBe("invalid-disposition");
    expect(code(decideDisposition(finding, "x", facts()))).toBe("invalid-disposition");
  });
  test("rejected and moved wait for a pending or unrecorded decision, fixed does not", () => {
    expect(code(decideDisposition(pending, { kind: "rejected", reason: "r" }, facts()))).toBe(
      "decision-pending",
    );
    expect(code(decideDisposition(pending, move(), facts({ targetChange: target() })))).toBe(
      "decision-pending",
    );
    expect(
      code(
        decideDisposition(
          finding,
          { kind: "rejected", reason: "r" },
          facts({ answeredUnrecorded: true }),
        ),
      ),
    ).toBe("decision-pending");
    const fixed = { kind: "fixed", evidence: { commit: "c2" } };
    expect(code(decideDisposition(pending, fixed, facts({ commitVerified: true })))).toBe("ok");
  });
  test("bad link targets", () => {
    expect(code(decideDisposition(finding, move("c9"), facts()))).toBe("target-not-open");
    expect(code(decideDisposition(finding, move(CHANGE), facts({ targetChange: target() })))).toBe(
      "invalid-target",
    );
    const other = target({ projectId: idOf("project", "other") });
    expect(code(decideDisposition(finding, move(), facts({ targetChange: other })))).toBe(
      "invalid-target",
    );
    expect(
      code(
        decideDisposition(
          finding,
          move(),
          facts({ targetChange: target({ stage: "closed", closeOutcome: "merged" }) }),
        ),
      ),
    ).toBe("target-not-open");
  });
  test("refusals follow the spec order", () => {
    const toOrigin = move(CHANGE);
    expect(code(decideDisposition(pending, toOrigin, facts({ targetChange: target() })))).toBe(
      "decision-pending",
    );
    const closed = target({ id: CHANGE, stage: "closed", closeOutcome: "merged" });
    expect(code(decideDisposition(finding, toOrigin, facts({ targetChange: closed })))).toBe(
      "invalid-target",
    );
  });
  test("moved-to-change and rejected succeed", () => {
    const moved = decideDisposition(finding, move(), facts({ targetChange: target() }));
    expect(moved).toEqual({
      ok: true,
      value: {
        kind: "moved-to-change",
        changeId: idOf("change", "c9"),
        reason: "r",
        by: "agent",
        at: "2026-01-01T00:00:00Z",
      },
    });
    const rejected = decideDisposition(
      finding,
      { kind: "rejected", reason: "r", verification: "run-1" },
      facts(),
    );
    expect(rejected.ok && rejected.value).toMatchObject({
      kind: "rejected",
      verification: "run-1",
    });
  });
  test("fixed needs a verified commit", () => {
    const item = { kind: "fixed", evidence: { commit: "c2" } };
    expect(code(decideDisposition(finding, item, facts({ commitVerified: false })))).toBe(
      "fix-not-verified",
    );
    expect(code(decideDisposition(finding, item, facts()))).toBe("fix-not-verified");
    const done = decideDisposition(finding, item, facts({ commitVerified: true }));
    expect(done.ok && done.value).toMatchObject({
      kind: "fixed",
      evidence: { commit: "c2" },
      reason: "",
    });
  });
  test("fixed on a file finding without a commit is invalid", () => {
    const item = { kind: "fixed", evidence: { ref: "ref:req/r-3", version: 3 } };
    expect(code(decideDisposition(finding, item, facts({ commitVerified: true })))).toBe(
      "invalid-disposition",
    );
  });
  test("reference fix needs a version after the stored one and not past current", () => {
    const at = (version: number) => ({ kind: "fixed", evidence: { ref: "ref:req/r-3", version } });
    const f = facts({ refVersion: 3 });
    expect(code(decideDisposition(refFinding, at(2), f))).toBe("fix-not-verified");
    expect(code(decideDisposition(refFinding, at(4), f))).toBe("fix-not-verified");
    expect(code(decideDisposition(refFinding, at(3), f))).toBe("ok");
    expect(code(decideDisposition(refFinding, at(3), facts()))).toBe("fix-not-verified");
    expect(
      code(decideDisposition(refFinding, { kind: "fixed", evidence: { commit: "c" } }, f)),
    ).toBe("invalid-disposition");
  });
});
