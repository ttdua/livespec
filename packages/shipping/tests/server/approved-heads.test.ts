import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readApprovedHead } from "../../src/server/approval.ts";
import { createApprovedHeads, type ApprovedHeads } from "../../src/server/approved-heads.ts";
import { publish } from "../../src/server/publish.ts";
import { createSync } from "../../src/server/sync.ts";
import { FakeShipRepo } from "../fakes/ports.ts";
import {
  CAP,
  GREEN,
  OTHER,
  gateId,
  must,
  recordingLogger,
  setupShipping,
  type Harness,
} from "./test-support.ts";

function setup() {
  const repo = new FakeShipRepo();
  repo.addBranch(CAP, "c1");
  const logger = recordingLogger();
  return { repo, logger, heads: createApprovedHeads({ repo, logger }) };
}

test("two entries for one approval share the read that started first", async () => {
  const { repo, heads } = setup();
  const release = Promise.withResolvers<void>();
  const read = repo.head.bind(repo);
  repo.head = async (id) => {
    repo.head = read;
    const head = await read(id);
    await release.promise;
    return head;
  };
  const first = heads.of(CAP, gateId(2));
  repo.commit(CAP, "c2");
  const second = heads.of(CAP, gateId(2));
  release.resolve();
  expect(await Promise.all([second, first])).toEqual([
    { ok: true, value: "c1" },
    { ok: true, value: "c1" },
  ]);
});

test("each approval and each change has its own head", async () => {
  const { repo, heads } = setup();
  repo.addBranch(OTHER, "o1");
  await heads.of(CAP, gateId(1));
  repo.commit(CAP, "c2");
  expect(await heads.of(CAP, gateId(2))).toEqual({ ok: true, value: "c2" });
  expect(await heads.of(OTHER, gateId(1))).toEqual({ ok: true, value: "o1" });
  expect(await heads.of(CAP, gateId(1))).toEqual({ ok: true, value: "c1" });
});

test("a failed read stays failed until the approval is forgotten", async () => {
  const { repo, heads } = setup();
  repo.failNext("head", "git-failed");
  for (let i = 0; i < 2; i++) {
    expect(await heads.of(CAP, gateId(1))).toMatchObject({ error: { code: "git-failed" } });
  }
  heads.forget(CAP, gateId(1));
  expect(await heads.of(CAP, gateId(1))).toEqual({ ok: true, value: "c1" });
});

test("a read that throws is no head and logs the kind of the error only", async () => {
  const { repo, logger, heads } = setup();
  repo.head = async () => {
    throw new Error("token secret-token");
  };
  expect(await heads.of(CAP, gateId(1))).toMatchObject({ error: { code: "head-unreadable" } });
  expect(logger.logs).toEqual([
    {
      level: "error",
      msg: "reading the approved head failed",
      fields: { changeId: CAP, error: "Error" },
    },
  ]);
});

describe("in the synchronisation", () => {
  let h: Harness;
  let heads: ApprovedHeads;
  let sync: () => Promise<void>;
  beforeEach(async () => {
    h = await setupShipping();
    heads = createApprovedHeads(h.deps);
    sync = createSync(h.deps, heads);
  });
  afterEach(() => h.dispose());

  /** What a later read of gate `n` answers: the head kept for it, or `c2` once it was dropped. */
  async function headAfterCommit(n: number) {
    h.git.commit(CAP, "c2");
    return must(await heads.of(CAP, gateId(n)));
  }

  test("the attempt that stores an approval keeps no head", async () => {
    h.gates.approve(CAP, gateId(1), 1, "ship");
    await readApprovedHead(h.deps, heads, CAP);
    await publish(h.deps, heads, CAP);
    expect(await headAfterCommit(1)).toBe("c2");
  });

  test("a head left by an attempt that threw is dropped once the approval is gone", async () => {
    h.gates.approve(CAP, gateId(1), 1, "ship");
    const transaction = h.deps.db.transaction.bind(h.deps.db);
    h.deps.db.transaction = () => {
      throw new Error("disk full");
    };
    await sync();
    h.deps.db.transaction = transaction;
    await h.abandon();
    await sync();
    expect(await headAfterCommit(1)).toBe("c2");
  });

  test("an approval stored while its change is recorded merged keeps no head", async () => {
    h.gates.approve(CAP, gateId(1), 1, "ship");
    await sync();
    h.setChecks(GREEN);
    h.git.failNext("updateMain", "not-fast-forward");
    must(await h.merge());
    h.gates.approve(CAP, gateId(2), 1, "ship");
    await sync();
    expect(await h.shipment()).toMatchObject({ stage: "merged", requestId: gateId(2) });
    expect(await headAfterCommit(2)).toBe("c2");
  });

  test.each(["returned", "abandoned"] as const)(
    "an approval of a change that was %s while it waited keeps no head",
    async (end) => {
      h.gates.approve(CAP, gateId(1), 1, "ship");
      await readApprovedHead(h.deps, heads, CAP);
      await (end === "returned" ? h.returnTo("build") : h.abandon());
      expect(await publish(h.deps, heads, CAP)).toBeUndefined();
      await sync();
      expect(await headAfterCommit(1)).toBe("c2");
    },
  );

  test("an approval that is not stored yet keeps its first head over a synchronisation", async () => {
    h.gates.approve(CAP, gateId(1), 1, "ship");
    const transaction = h.deps.db.transaction.bind(h.deps.db);
    h.deps.db.transaction = () => {
      throw new Error("disk full");
    };
    await sync();
    h.deps.db.transaction = transaction;
    expect(await h.shipment()).toBeUndefined();
    expect(await headAfterCommit(1)).toBe("c1");
  });
});
