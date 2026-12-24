import {
  domainError,
  err,
  idOf,
  ok,
  parseId,
  type Async,
  type ChangeId,
  type Clock,
  type DomainEvent,
  type ForgePort,
  type IdGenerator,
  type Priority,
  type ProjectId,
  type RepoRef,
  type RequestId,
  type ShapingId,
} from "@livespec/contracts";
import type { UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ShapingPin } from "../../src/domain/shaping.ts";
import type {
  ChangeCreator,
  ChangeStageOf,
  NewChangeRequest,
  PackPins,
  ShapingForge,
  ShapingLimit,
  ShapingReviews,
  ShapingSignals,
} from "../../src/server/ports.ts";
import type { ShapingsDb } from "../../src/store/schema.ts";
import type { ShapingFakeTables } from "./migrations.ts";

export type FakeDb = ShapingsDb & ShapingFakeTables;
export type FakeUnit = UnitOfWork<FakeDb, DomainEvent>;

export class FakePackPins implements PackPins {
  private readonly pins = new Map<
    ProjectId,
    ShapingPin | "project-not-found" | "pack-not-installed"
  >();

  set(projectId: ProjectId, pin: ShapingPin | "project-not-found" | "pack-not-installed"): void {
    this.pins.set(projectId, pin);
  }

  async pin(projectId: ProjectId) {
    const pin = this.pins.get(projectId) ?? "project-not-found";
    return typeof pin === "string" ? err(domainError(pin, `${pin}: ${projectId}`)) : ok(pin);
  }
}

export class FakeShapingLimit implements ShapingLimit {
  private value = 2;
  set(n: number): void {
    this.value = n;
  }
  async max(): Promise<number> {
    return this.value;
  }
}

export class FakeShapingSignals implements ShapingSignals {
  calls = 0;
  private readonly byProject = new Map<ProjectId, ReadonlySet<ShapingId>>();
  set(projectId: ProjectId, ids: readonly ShapingId[]): void {
    this.byProject.set(projectId, new Set(ids));
  }
  async pending(projectId: ProjectId): Promise<ReadonlySet<ShapingId>> {
    this.calls += 1;
    return this.byProject.get(projectId) ?? new Set();
  }
}

export class FakeShapingForge implements ShapingForge {
  private readonly forges = new Map<ProjectId, { forge: ForgePort; repo: RepoRef }>();
  set(projectId: ProjectId, value: { forge: ForgePort; repo: RepoRef }): void {
    this.forges.set(projectId, value);
  }
  async forProject(projectId: ProjectId) {
    const found = this.forges.get(projectId);
    return found === undefined
      ? err(domainError("unavailable", `no forge for ${projectId}`))
      : ok(found);
  }
}

type ReviewRequest = Parameters<ShapingReviews<FakeUnit>["open"]>[1];

const reviewRow = (req: ReviewRequest, key: string, requestId: string) => ({
  idempotency_key: key,
  request_id: requestId,
  project_id: req.projectId,
  shaping_id: req.shapingId,
  round: req.round,
  version: req.version,
  content: JSON.stringify(req.content),
  state: "open",
  reason: null,
});

/** Idempotent per key; rows are written through the unit. */
export class FakeShapingReviews implements ShapingReviews<FakeUnit> {
  withdrawCalls = 0;
  private withdrawFailure: string | undefined;
  private failing = false;
  private dirty = false;

  fail(on: boolean): void {
    this.failing = on;
  }

  /** Fails like `fail`, but writes a row and records an event first (a port that wrote then refused). */
  failAfterWrite(on: boolean): void {
    this.failing = on;
    this.dirty = on;
  }

  /** Makes `withdraw` throw `message` after its write. */
  throwOnWithdraw(message: string): void {
    this.withdrawFailure = message;
  }

  async open(unit: FakeUnit, req: ReviewRequest): Async<RequestId, "unavailable"> {
    if (this.dirty) {
      await unit.trx
        .insertInto("shapingfake_review")
        .values(reviewRow(req, `dirty:${req.key}`, "dirty"))
        .execute();
      unit.recordEvent({
        id: idOf("event", `dirty-${req.key}`),
        type: "shaping.step-recorded",
        occurredAt: new Date(0),
        projectId: req.projectId,
        payload: { shapingId: req.shapingId, step: "brief-submitted" },
      });
    }
    if (this.failing) return err(domainError("unavailable", "reviews are unavailable"));
    const existing = await unit.trx
      .selectFrom("shapingfake_review")
      .select("request_id")
      .where("idempotency_key", "=", req.key)
      .executeTakeFirst();
    if (existing !== undefined) return ok(idOf("request", existing.request_id));
    const requestId = idOf("request", `review:${req.key}`);
    await unit.trx
      .insertInto("shapingfake_review")
      .values(reviewRow(req, req.key, requestId))
      .execute();
    return ok(requestId);
  }

  async withdraw(unit: FakeUnit, requestId: RequestId, reason: string): Promise<void> {
    this.withdrawCalls += 1;
    await unit.trx
      .updateTable("shapingfake_review")
      .set({ state: "withdrawn", reason })
      .where("request_id", "=", requestId)
      .where("state", "=", "open")
      .execute();
    if (this.withdrawFailure !== undefined) throw new Error(this.withdrawFailure);
  }

  async opened(db: Kysely<FakeDb>) {
    const rows = await db
      .selectFrom("shapingfake_review")
      .selectAll()
      .orderBy("request_id")
      .execute();
    return rows.map((r) => ({ ...r, content: JSON.parse(r.content) }));
  }
}

type Stage = ChangeStageOf["stage"];

const isStage = (v: string): v is Stage => v === "not-started" || v === "started" || v === "closed";

/** A changes service stand-in over `shapingfake_*` tables; refuses by call count per unit. */
export class FakeChangeCreator implements ChangeCreator<FakeUnit> {
  private refusal: { n: number; code: string } | undefined;
  private readonly noteRefusals = new Map<ChangeId, string>();
  private readonly calls = new WeakMap<object, number>();

  constructor(
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  /** Refuses the creation that is the `n`th (from 0) call of a unit with `code`. */
  refuseOn(n: number, code: string): void {
    this.refusal = { n, code };
  }

  /** Refuses `appendNote` on `changeId` with `code`. */
  refuseNoteOn(changeId: ChangeId, code: string): void {
    this.noteRefusals.set(changeId, code);
  }

  async seed(
    db: Kysely<FakeDb>,
    change: { projectId: ProjectId; id: ChangeId; name: string; stage: Stage },
  ): Promise<void> {
    await db
      .insertInto("shapingfake_change")
      .values({
        id: change.id,
        project_id: change.projectId,
        name: change.name,
        stage: change.stage,
        priority: "normal",
        depends_on: "[]",
        shaping_id: null,
        context: null,
        idempotency_key: null,
        seq: await this.nextSeq(db),
      })
      .execute();
  }

  async changes(db: Kysely<FakeDb>) {
    const rows = await db
      .selectFrom("shapingfake_change")
      .selectAll()
      .where("shaping_id", "is not", null)
      .orderBy("seq")
      .execute();
    return rows.map((r) => ({
      id: idOf("change", r.id),
      projectId: idOf("project", r.project_id),
      name: r.name,
      priority: r.priority,
      dependsOn: dependsOf(r.depends_on),
      shapingId: r.shaping_id,
      context: r.context === null ? undefined : JSON.parse(r.context),
      key: r.idempotency_key,
    }));
  }

  async notes(db: Kysely<FakeDb>) {
    return db
      .selectFrom("shapingfake_note")
      .select(["change_id", "note"])
      .orderBy("change_id")
      .orderBy("seq")
      .execute();
  }

  async stages(unit: FakeUnit, projectId: ProjectId, ids: readonly ChangeId[]) {
    const out = new Map<ChangeId, ChangeStageOf | "missing">();
    for (const id of ids) {
      const row = await unit.trx
        .selectFrom("shapingfake_change")
        .select(["name", "stage"])
        .where("id", "=", id)
        .where("project_id", "=", projectId)
        .executeTakeFirst();
      out.set(
        id,
        row === undefined || !isStage(row.stage) ? "missing" : { name: row.name, stage: row.stage },
      );
    }
    return out;
  }

  async create(
    unit: FakeUnit,
    req: NewChangeRequest,
  ): Async<{ id: ChangeId; name: string }, string> {
    const call = this.calls.get(unit) ?? 0;
    this.calls.set(unit, call + 1);
    if (this.refusal !== undefined && this.refusal.n === call) {
      return err(domainError(this.refusal.code, `refused: ${req.base}`));
    }
    const existing = await unit.trx
      .selectFrom("shapingfake_change")
      .select(["id", "name"])
      .where("project_id", "=", req.projectId)
      .where("idempotency_key", "=", req.key)
      .executeTakeFirst();
    if (existing !== undefined) return ok({ id: idOf("change", existing.id), name: existing.name });
    const taken = new Set(
      (
        await unit.trx
          .selectFrom("shapingfake_change")
          .select("name")
          .where("project_id", "=", req.projectId)
          .execute()
      ).map((r) => r.name),
    );
    let name = req.base;
    for (let n = 2; taken.has(name); n++) name = `${req.base}-${n}`;
    const id = this.ids.next("change");
    await unit.trx
      .insertInto("shapingfake_change")
      .values({
        id,
        project_id: req.projectId,
        name,
        stage: "not-started",
        priority: req.priority satisfies Priority,
        depends_on: JSON.stringify(req.dependsOn),
        shaping_id: req.shapingId,
        context: JSON.stringify(req.context),
        idempotency_key: req.key,
        seq: await this.nextSeq(unit.trx),
      })
      .execute();
    unit.recordEvent({
      id: this.ids.next("event"),
      type: "change.created",
      occurredAt: this.clock.now(),
      projectId: req.projectId,
      payload: { changeId: id, name, shapingId: req.shapingId },
    });
    return ok({ id, name });
  }

  async appendNote(unit: FakeUnit, changeId: ChangeId, note: string): Async<void, string> {
    const call = this.calls.get(unit) ?? 0;
    this.calls.set(unit, call + 1);
    const refusal = this.noteRefusals.get(changeId);
    if (refusal !== undefined) return err(domainError(refusal, `refused note on ${changeId}`));
    const row = await unit.trx
      .selectFrom("shapingfake_change")
      .select("stage")
      .where("id", "=", changeId)
      .executeTakeFirst();
    if (row === undefined) return err(domainError("change-not-found", `no change ${changeId}`));
    const last = await unit.trx
      .selectFrom("shapingfake_note")
      .select((eb) => eb.fn.max("seq").as("seq"))
      .where("change_id", "=", changeId)
      .executeTakeFirst();
    await unit.trx
      .insertInto("shapingfake_note")
      .values({ change_id: changeId, seq: (last?.seq ?? 0) + 1, note })
      .execute();
    return ok(undefined);
  }

  private async nextSeq(db: Kysely<FakeDb>): Promise<number> {
    const row = await db
      .selectFrom("shapingfake_change")
      .select((eb) => eb.fn.max("seq").as("seq"))
      .executeTakeFirst();
    return (row?.seq ?? 0) + 1;
  }
}

function dependsOf(raw: string): ChangeId[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((v) => {
    if (typeof v !== "string") return [];
    const id = parseId("change", v);
    return id.ok ? [id.value] : [];
  });
}
