import { approvalOutdated } from "../../src/domain/problems.ts";
import { approvedAgain } from "../../src/domain/transitions.ts";
import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { isMergeUnseen, type Shipment } from "../../src/domain/shipment.ts";
import {
  abandoned,
  approvalLeft,
  approvalUsed,
  beginMerge,
  beginPublish,
  failed,
  forgetMerged,
  foundMerged,
  mergeEnded,
  mergeSeen,
  merged,
  publishOvertaken,
  published,
  readPull,
  unrecorded,
} from "../../src/domain/transitions.ts";
import { problemOf, pullOf, shipmentIn } from "../testing/builders.ts";

const NEXT = idOf("request", "req-2");
const approval = { requestId: NEXT, head: "head-2" };
const mergedPull = pullOf({ state: "merged" });

describe("stage table", () => {
  test("publishing becomes open when the pull request is stored", () => {
    const s = failed(shipmentIn.publishing(), problemOf());
    const next = published(s, pullOf());
    expect(next).toEqual({ ...shipmentIn.open(), version: 3 });
  });

  test("publishing lands when its older pull request was merged on the forge", () => {
    const s = failed({ ...shipmentIn.publishing(), pull: pullOf() }, problemOf());
    expect(readPull(s, mergedPull, "merge-1")).toEqual({ ...shipmentIn.landing(), version: 3 });
  });

  test("open becomes publishing on a new approval and keeps the pull request", () => {
    expect(beginPublish(shipmentIn.open(), approval)).toEqual({
      ...shipmentIn.publishing(),
      requestId: NEXT,
      approvedHead: "head-2",
      pull: pullOf(),
      version: 2,
    });
  });

  test("open becomes merging with the pull request read for the decision", () => {
    const read = pullOf({ headSha: "head-2" });
    expect(beginMerge(shipmentIn.open(), read)).toEqual({
      ...shipmentIn.merging(),
      pull: read,
      version: 2,
    });
  });

  const { approvedHead: _published, ...landingWithoutHead } = shipmentIn.landing();

  test("open lands without the head of its published approval", () => {
    const landed = readPull(shipmentIn.open(), mergedPull, "merge-1");
    expect(landed).toEqual({ ...landingWithoutHead, version: 2 } as Shipment);
    expect(landed).not.toHaveProperty("approvedHead");
  });

  test("merging lands without the head of its published approval", () => {
    const landed = mergeEnded(shipmentIn.merging(), mergedPull, "merge-1");
    expect(landed).toEqual({ ...landingWithoutHead, version: 2 } as Shipment);
    expect(landed).not.toHaveProperty("approvedHead");
  });

  test.each(["open", "closed"] as const)(
    "merging returns to open when the pull request is still %s",
    (state) => {
      expect(mergeEnded(shipmentIn.merging(), pullOf({ state }))).toEqual({
        ...shipmentIn.open(),
        pull: pullOf({ state }),
        version: 2,
      });
    },
  );

  test("landing becomes merged and drops the problem", () => {
    const s = failed(shipmentIn.landing(), problemOf({ step: "main-clone" }));
    expect(merged(s)).toEqual({ ...shipmentIn.merged(), version: 3 });
  });

  test("landing becomes unrecorded with the problem", () => {
    const problem = problemOf({ step: "record", code: "head-moved" });
    expect(unrecorded(shipmentIn.landing(), problem)).toEqual({
      ...shipmentIn.unrecorded(),
      version: 2,
    });
  });

  test("unrecorded becomes merged when the landing is repeated", () => {
    expect(merged(shipmentIn.unrecorded())).toEqual({ ...shipmentIn.merged(), version: 2 });
  });

  test("unrecorded stays unrecorded when the repeat is refused", () => {
    const problem = problemOf({ step: "record", code: "phase-incomplete" });
    expect(unrecorded(shipmentIn.unrecorded(), problem)).toEqual({
      ...shipmentIn.unrecorded(),
      problem,
      version: 2,
    } as Shipment);
  });

  test.each(["publishing", "open", "unrecorded"] as const)("%s can be abandoned", (stage) => {
    const s = shipmentIn[stage]();
    const next = abandoned(s);
    expect(next).toEqual({
      ...shipmentIn.abandoned(),
      ...("pull" in s ? { pull: s.pull } : {}),
      version: 2,
    } as Shipment);
  });
});

describe("publishing", () => {
  test("beginPublish from unrecorded with another head has no pull, merge commit or problem", () => {
    expect(beginPublish(shipmentIn.unrecorded(), approval)).toEqual({
      ...shipmentIn.publishing(),
      requestId: NEXT,
      approvedHead: "head-2",
      version: 2,
    });
  });

  test.each([{ requestId: NEXT }, { requestId: NEXT, head: "head-1" }])(
    "beginPublish never forgets a merged pull request without another head",
    (again) => {
      expect(() => beginPublish(shipmentIn.unrecorded(), again)).toThrow(
        "beginPublish from unrecorded",
      );
    },
  );

  test("beginPublish of a publishing shipment takes the new approval and drops the problem", () => {
    const s = failed({ ...shipmentIn.publishing(), pull: pullOf() }, problemOf());
    expect(beginPublish(s, approval)).toEqual({
      ...shipmentIn.publishing(),
      requestId: NEXT,
      approvedHead: "head-2",
      pull: pullOf(),
      version: 3,
    });
  });

  test("beginPublish without a head leaves the approved head absent", () => {
    expect(beginPublish(shipmentIn.open(), { requestId: NEXT })).not.toHaveProperty("approvedHead");
  });

  test("foundMerged keeps publishing with the merged pull request, and nothing else allows it", () => {
    const s = failed(shipmentIn.publishing(), problemOf());
    expect(foundMerged(s, mergedPull)).toEqual({ ...s, pull: mergedPull, version: 3 });
    expect(() => foundMerged(shipmentIn.open(), mergedPull)).toThrow("foundMerged from open");
  });

  test.each([
    ["published", (s: Shipment) => published(s, pullOf())],
    ["readPull", (s: Shipment) => readPull(s, pullOf())],
    ["foundMerged", (s: Shipment) => foundMerged(s, mergedPull)],
    ["forgetMerged", forgetMerged],
    ["failed", (s: Shipment) => failed(s, problemOf())],
  ] as const)("%s leaves an absent approved head absent", (_name, move) => {
    const s = beginPublish(shipmentIn.open(), { requestId: NEXT });
    expect(move(s)).not.toHaveProperty("approvedHead");
  });

  test("publishOvertaken keeps the approval and forgets the merged pull request", () => {
    const s = { ...shipmentIn.unrecorded(), approvedHead: "head-2" };
    expect(publishOvertaken(s)).toEqual({
      ...shipmentIn.publishing(),
      approvedHead: "head-2",
      version: 2,
    });
  });

  test("forgetMerged drops the pull request and the problem only", () => {
    const s = failed({ ...shipmentIn.publishing(), pull: mergedPull }, problemOf());
    expect(forgetMerged(s)).toEqual({ ...shipmentIn.publishing(), version: 3 });
  });

  test.each(["publishing", "open", "unrecorded"] as const)(
    "beginPublish of a %s shipment with the stored request id throws",
    (stage) => {
      const s = shipmentIn[stage]();
      expect(() => beginPublish(s, { requestId: s.requestId, head: "head-2" })).toThrow(
        `request ${s.requestId} is already stored`,
      );
    },
  );
});

describe("merge outcome", () => {
  test("a merged pull request without its merge commit throws", () => {
    expect(() => readPull(shipmentIn.open(), mergedPull)).toThrow("merge commit");
    expect(() => mergeEnded(shipmentIn.merging(), mergedPull)).toThrow("merge commit");
  });

  test.each(["publishing", "open"] as const)("a read keeps the stage %s", (stage) => {
    const s: Shipment = { ...shipmentIn.open(), stage, pull: pullOf() };
    const read = pullOf({ checks: [{ name: "ci", state: "success" }] });
    expect(readPull(s, read)).toEqual({ ...s, pull: read, version: 2 } as Shipment);
  });
});

describe("failed", () => {
  test.each(["publishing", "landing"] as const)("stores the problem of a %s shipment", (stage) => {
    expect(failed(shipmentIn[stage](), problemOf())).toEqual({
      ...shipmentIn[stage](),
      problem: problemOf(),
      version: 2,
    } as Shipment);
  });

  test("the same step, code and message returns the same object", () => {
    const s = failed(shipmentIn.publishing(), problemOf());
    expect(failed(s, problemOf())).toBe(s);
  });

  test.each([{ step: "main-clone" as const }, { code: "other" }, { message: "other" }])(
    "another %o is stored",
    (patch) => {
      const s = failed(shipmentIn.publishing(), problemOf());
      expect(failed(s, problemOf(patch)).version).toBe(3);
    },
  );
});

const ALL = Object.keys(shipmentIn) as Shipment["stage"][];
const TRANSITIONS: [string, Shipment["stage"][], (s: Shipment) => Shipment][] = [
  ["beginPublish", ["publishing", "open", "unrecorded"], (s) => beginPublish(s, approval)],
  ["publishOvertaken", ["unrecorded"], publishOvertaken],
  ["forgetMerged", ["publishing"], forgetMerged],
  ["published", ["publishing"], (s) => published(s, pullOf())],
  ["readPull", ["publishing", "open"], (s) => readPull(s, pullOf())],
  ["beginMerge", ["open"], (s) => beginMerge(s, pullOf())],
  ["mergeEnded", ["merging"], (s) => mergeEnded(s, pullOf())],
  ["merged", ["landing", "unrecorded"], merged],
  ["unrecorded", ["landing", "unrecorded"], (s) => unrecorded(s, problemOf())],
  ["failed", ["publishing", "landing"], (s) => failed(s, problemOf())],
  ["abandoned", ["publishing", "open", "unrecorded"], abandoned],
];

describe("forbidden stages", () => {
  const refused = TRANSITIONS.flatMap(([name, allowed, run]) =>
    ALL.filter((stage) => !allowed.includes(stage)).map((stage) => ({ name, stage, run })),
  );

  test.each(refused)("$name from $stage throws with both names", ({ name, stage, run }) => {
    expect(() => run(shipmentIn[stage]())).toThrow(`${name} from ${stage}`);
  });
});

test("approvedAgain stores the approval of an unrecorded shipment and keeps the rest", () => {
  const s = shipmentIn.unrecorded();
  const requestId = idOf("request", "req-2");
  expect(approvedAgain(s, { requestId, head: "head-1" })).toEqual({
    ...s,
    requestId,
    approvedHead: "head-1",
    version: 2,
  });
});

test("approvedAgain without a head drops the approved head and needs a new gate", () => {
  const { approvedHead: _head, ...rest } = shipmentIn.unrecorded();
  const requestId = idOf("request", "req-2");
  expect(approvedAgain(shipmentIn.unrecorded(), { requestId })).toEqual({
    ...rest,
    requestId,
    problem: approvalOutdated,
    version: 2,
  } as Shipment);
});

const waiting = () => approvedAgain(shipmentIn.merging(), approval);
const approvedSince = { requestId: NEXT, approvedHead: "head-2" };

test("approvedAgain of a merging shipment marks the waiting approval, not a problem", () => {
  expect(waiting()).toStrictEqual({
    ...shipmentIn.merging(),
    ...approvedSince,
    approvalWaiting: true,
    version: 2,
  } as Shipment);
});

test.each(["open", "closed"] as const)(
  "a merge with a waiting approval that ends %s publishes it",
  (state) => {
    expect(mergeEnded(waiting(), pullOf({ state }))).toStrictEqual({
      ...shipmentIn.publishing(),
      ...approvedSince,
      pull: pullOf({ state }),
      version: 3,
    } as Shipment);
  },
);

test("a merge with a waiting approval that ends merged lands with its head", () => {
  expect(mergeEnded(waiting(), mergedPull, "merge-1")).toStrictEqual({
    ...shipmentIn.landing(),
    ...approvedSince,
    version: 3,
  } as Shipment);
});

test("approvedAgain of a landing shipment keeps its problem", () => {
  const s = failed(shipmentIn.landing(), problemOf({ step: "main-clone" }));
  expect(approvedAgain(s, approval)).toEqual({
    ...s,
    requestId: NEXT,
    approvedHead: "head-2",
    version: 3,
  });
  expect(approvedAgain(s, { requestId: NEXT })).not.toHaveProperty("approvedHead");
});

test.each(["publishing", "open", "merged", "abandoned"] as const)(
  "approvedAgain from %s throws",
  (stage) => {
    expect(() => approvedAgain(shipmentIn[stage](), approval)).toThrow(
      `approvedAgain from ${stage} is not allowed`,
    );
  },
);

describe("a merge commit that is not known yet", () => {
  const missing = problemOf({ step: "record", code: "merge-commit-missing" });
  const unseen = (): Shipment =>
    unrecorded(
      {
        ...shipmentIn.landing(),
        pull: pullOf({ state: "merged", headSha: "merge-1" }),
      },
      missing,
    );

  test("is unseen only while the merge commit itself stands for the merged head", () => {
    expect(isMergeUnseen(unseen())).toBe(true);
    expect(isMergeUnseen(unrecorded(shipmentIn.landing(), missing))).toBe(false);
    expect(isMergeUnseen(shipmentIn.unrecorded())).toBe(false);
    expect(isMergeUnseen(shipmentIn.landing())).toBe(false);
  });

  test("mergeSeen stores the merged head and drops the used approval", () => {
    const moved = problemOf({ step: "record", code: "head-moved" });
    const { approvedHead: _used, ...kept } = unseen();
    const expected = { ...kept, pull: mergedPull, problem: moved, version: unseen().version + 1 };
    expect(mergeSeen(unseen(), mergedPull, moved)).toEqual(expected as Shipment);
  });

  test("an approval without a head keeps the unseen merge", () => {
    const s = approvedAgain(unseen(), { requestId: NEXT });
    expect(s).toMatchObject({ requestId: NEXT, problem: missing });
    expect(s.approvedHead).toBeUndefined();
  });

  test("approvalUsed drops the approved head of a landed merge only", () => {
    const landed = approvalLeft(shipmentIn.landing(), "head-2");
    expect(approvalUsed(landed)).not.toHaveProperty("approvedHead");
    expect(() => approvalUsed(shipmentIn.open())).toThrow("not allowed");
  });

  test("approvalLeft keeps the approved head of a landed merge only", () => {
    expect(approvalLeft(shipmentIn.landing(), "head-2").approvedHead).toBe("head-2");
    expect(approvalLeft(shipmentIn.unrecorded(), "head-2").approvedHead).toBe("head-2");
    expect(() => approvalLeft(shipmentIn.open(), "head-2")).toThrow("not allowed");
    expect(() => mergeSeen(shipmentIn.open(), mergedPull, missing)).toThrow("not allowed");
  });
});
