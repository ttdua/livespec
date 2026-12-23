import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import type { ChangeId, DocId, UnitId } from "@livespec/contracts";
import { unitPath } from "@livespec/repo-git";
import {
  ChangesToken,
  RequestsToken,
  UnitsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { until } from "../support/sessions.ts";
import {
  changeInPlan,
  changeRefOf,
  setup,
  VERIFY,
  writeForm,
  type World,
} from "./support/units-world.ts";

type Planned = { w: World; changeId: ChangeId; requirementId: DocId; unitId: UnitId };

/** A change in `build` whose locked plan holds unit `form`, with every lock event published. */
async function buildWorld(): Promise<Planned> {
  const w = await setup({ loops: { change_iterations: 0, fix_rounds: 1 } });
  const { changeId, requirementId } = await changeInPlan(w);
  await writeForm(w, changeId, requirementId);
  const moved = await w.app.resolve(ChangesToken).nextPhase(changeId, "user");
  if (!moved.ok) throw new Error(moved.error.code);
  const units = w.app.resolve(UnitsToken);
  await until(async () => {
    const { plan } = await units.listUnits(changeId);
    return (
      plan?.lock !== undefined &&
      w.bus.published.some((e) => e.type === "units.changed" && e.payload.version === plan.version)
    );
  }, "plan lock published");
  const unit = (await units.listUnits(changeId)).units[0];
  if (unit === undefined) throw new Error("no unit");
  return { w, changeId, requirementId, unitId: unit.id };
}

/** Starts `form` red and commits in its worktree, so that a finish can use its only round. */
async function startAndCommit({ w, unitId }: Planned): Promise<void> {
  const started = await w.app.resolve(UnitsToken).start(unitId, {});
  if (!started.ok) throw new Error(started.error.code);
  const dir = unitPath({ ...(await changeRefOf(w)), unit: "form" });
  await w.git.writeFile(dir, "src/form.ts", "export const cap = 1;\n");
  const committed = await w.git.commitAll(dir, {
    message: "add the cap",
    trailers: [{ key: "Livespec-Unit", value: "per-ip-cap/form" }],
  });
  if (!committed.ok) throw new Error(committed.error.code);
}

/** Everything the three commands write, on both sides of their transaction. */
async function stored({ w, changeId }: Planned) {
  const changes = w.app.resolve(ChangesToken);
  return {
    waiting: await w.app.resolve(RequestsToken).listWaiting(w.projectId),
    timeline: await changes.timeline(changeId),
    units: await w.app.resolve(UnitsToken).listUnits(changeId),
  };
}

/** Runs `work` while every insert into `table` of the store fails with `boom`. */
async function whileInsertFails<T>(w: World, table: string, work: () => Promise<T>): Promise<T> {
  using db = new Database(w.storePath);
  db.run(`create trigger fail_write before insert on ${table}
    begin select raise(abort, 'boom'); end`);
  try {
    return await work();
  } finally {
    db.run("drop trigger fail_write");
  }
}

type Command = {
  name: string;
  /** The table of the command's own write; the other failing table is `request`. */
  own: string;
  kind: "stuck" | "amendment";
  prepare(p: Planned): Promise<void>;
  run(p: Planned): Promise<{ ok: boolean }>;
};

const COMMANDS: readonly Command[] = [
  {
    name: "returnToPhase",
    own: "change_step",
    kind: "stuck",
    prepare: async () => {},
    run: ({ w, changeId }) =>
      w.app
        .resolve(ChangesToken)
        .returnToPhase(changeId, { phaseId: "define", reason: "the scope was wrong" }, "user"),
  },
  {
    name: "finish",
    own: "unit_receipt",
    kind: "stuck",
    prepare: startAndCommit,
    run: ({ w, unitId }) => w.app.resolve(UnitsToken).finish(unitId, {}),
  },
  {
    name: "requestAmendment",
    own: "unit_amendment",
    kind: "amendment",
    prepare: async () => {},
    run: ({ w, changeId, requirementId }) =>
      w.app.resolve(UnitsToken).requestAmendment(
        changeId,
        {
          op: "edit",
          unitName: "form",
          reason: "the files are incomplete",
          contract: {
            covers: [requirementId],
            scenarios: [{ requirementId, name: "Over cap" }],
            files: ["src/form.ts", "src/cap.ts"],
            depends: [],
            verify: VERIFY,
          },
        },
        {},
      ),
  },
];

const ROWS = COMMANDS.flatMap((command) =>
  [command.own, "request"].map((table) => ({ ...command, table })),
);

const WRITTEN_BY_THE_UNIT = /^(request\.opened|change\..+|units\.changed|unit\.attempt-finished)$/;

describe("requests in the command's transaction", () => {
  test.each(ROWS)(
    "$name with a failing $table insert stores and publishes nothing",
    async ({ table, kind, prepare, run }) => {
      const p = await buildWorld();
      try {
        await prepare(p);
        const before = await stored(p);
        expect(before.waiting).toEqual([]);
        const published = p.w.bus.published.length;

        await expect(whileInsertFails(p.w, table, () => run(p))).rejects.toThrow("boom");

        expect(await stored(p)).toEqual(before);
        const types = p.w.bus.published.slice(published).map((e) => e.type);
        expect(types.filter((type) => WRITTEN_BY_THE_UNIT.test(type))).toEqual([]);

        expect((await run(p)).ok).toBe(true);
        expect((await stored(p)).waiting).toMatchObject([{ kind }]);
      } finally {
        await p.w.dispose();
      }
    },
    10_000, // timeout: wires the whole app and drives a change to build
  );

  test("a change abandoned during the last round's Verify leaves no receipt and no request", async () => {
    const p = await buildWorld();
    try {
      await startAndCommit(p);
      const units = p.w.app.resolve(UnitsToken);
      p.w.verify.duringNextRun = async () => {
        const abandoned = await p.w.app.resolve(ChangesToken).abandon(p.changeId, "user");
        if (!abandoned.ok) throw new Error(abandoned.error.code);
      };

      await expect(units.finish(p.unitId, {})).rejects.toThrow("not started");

      const after = await stored(p);
      expect(after.waiting).toEqual([]);
      expect(after.units.units[0]?.receipts.map((r) => r.kind)).toEqual(["start"]);
      const repeated = await units.finish(p.unitId, {});
      expect(!repeated.ok && repeated.error.code).toBe("change-closed");
      expect(await stored(p)).toEqual(after);
    } finally {
      await p.w.dispose();
    }
  }, 10_000); // timeout: wires the whole app and drives a change to build
});
