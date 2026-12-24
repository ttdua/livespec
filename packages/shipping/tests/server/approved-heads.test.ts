import { expect, test } from "bun:test";
import { createApprovedHeads } from "../../src/server/approved-heads.ts";
import { FakeShipRepo } from "../fakes/ports.ts";
import { CAP, OTHER, gateId, recordingLogger } from "./test-support.ts";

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
