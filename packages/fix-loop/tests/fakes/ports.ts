import {
  idOf,
  ok,
  type Async,
  type ChangeId,
  type FindingId,
  type ReviewId,
} from "@livespec/contracts";
import type { PhaseContext } from "@livespec/prompts";
import type { LoopChange, LoopFinding, LoopRound } from "../../src/domain/facts.ts";
import type { LoopChanges, LoopGit, LoopPack, LoopReviews } from "../../src/server/ports.ts";
import { Faults } from "./faults.ts";

export class FakeLoopChanges implements LoopChanges {
  readonly faults = new Faults();
  readonly #changes = new Map<ChangeId, LoopChange>();

  set(change: LoopChange): void {
    this.#changes.set(change.id, change);
  }

  get(id: ChangeId): Promise<LoopChange | undefined> {
    return this.faults.run("get", () => this.#changes.get(id));
  }
}

/** In-memory review rounds, numbered per change, phase, subject and persona. */
export class FakeLoopReviews implements LoopReviews {
  readonly faults = new Faults();
  readonly cancelled: { id: ReviewId; reason: string }[] = [];
  /** The commit a new round reviews. */
  head = "head-1";
  /** The phase a new round is opened in. */
  phaseId = "review";
  readonly #rounds: { changeId: ChangeId; round: LoopRound }[] = [];

  add(changeId: ChangeId, round: LoopRound): void {
    this.#rounds.push({ changeId, round });
  }

  update(id: ReviewId, patch: Partial<LoopRound>): void {
    for (const entry of this.#rounds) {
      if (entry.round.id === id) entry.round = { ...entry.round, ...patch };
    }
  }

  patchFinding(id: FindingId, patch: Partial<LoopFinding>): void {
    for (const entry of this.#rounds) {
      const findings = entry.round.findings.map((f) => (f.id === id ? { ...f, ...patch } : f));
      entry.round = { ...entry.round, findings };
    }
  }

  ofChange(id: ChangeId): Promise<readonly LoopRound[]> {
    return this.faults.run("ofChange", () =>
      this.#rounds.filter((e) => e.changeId === id).map((e) => e.round),
    );
  }

  openRound(r: Parameters<LoopReviews["openRound"]>[0]): Async<LoopRound, string> {
    return this.faults.run("openRound", () => {
      const refused = this.faults.refusal("openRound");
      if (refused) return refused;
      const key = JSON.stringify([r.changeId, this.phaseId, r.subject, r.persona]);
      const earlier = this.#rounds.filter(
        ({ changeId, round: { phaseId, subject, persona } }) =>
          JSON.stringify([changeId, phaseId, subject, persona]) === key,
      );
      const round: LoopRound = {
        id: idOf("review", `rev-${this.#rounds.length + 1}`),
        phaseId: this.phaseId,
        subject: r.subject,
        ...(r.persona === undefined ? {} : { persona: r.persona }),
        number: earlier.length + 1,
        reviewerSession: r.reviewerSession,
        headSha: this.head,
        state: "open",
        findings: [],
      };
      this.#rounds.push({ changeId: r.changeId, round });
      return ok(round);
    });
  }

  cancelRound(id: ReviewId, reason: string): Promise<void> {
    return this.faults.run("cancelRound", () => {
      const open = this.#rounds.some((e) => e.round.id === id && e.round.state === "open");
      if (!open) return;
      this.cancelled.push({ id, reason });
      this.update(id, { state: "cancelled" });
    });
  }
}

export class FakeLoopGit implements LoopGit {
  readonly faults = new Faults();
  base = "base-1";
  /** The commit checked out in every change worktree. */
  headSha = "head-1";
  size = { files: 1, lines: 10 };

  changeWorktree(changeId: ChangeId): Promise<string> {
    return this.faults.run("changeWorktree", () => `/work/${changeId}`);
  }

  head(): Promise<string> {
    return this.faults.run("head", () => this.headSha);
  }

  reviewBase(): Promise<string> {
    return this.faults.run("reviewBase", () => this.base);
  }

  diffStat(): Promise<{ files: number; lines: number }> {
    return this.faults.run("diffStat", () => this.size);
  }
}

export class FakeLoopPack implements LoopPack {
  readonly faults = new Faults();
  phase: PhaseContext | undefined;
  pinned: { versionId: string; phaseId: string } | undefined;
  readonly contexts: Parameters<LoopPack["context"]>[] = [];
  readonly pins: Parameters<LoopPack["pin"]>[] = [];

  context(...args: Parameters<LoopPack["context"]>): Promise<PhaseContext | undefined> {
    this.contexts.push(args);
    return this.faults.run("context", () => this.phase);
  }

  pin(
    ...args: Parameters<LoopPack["pin"]>
  ): Promise<{ versionId: string; phaseId: string } | undefined> {
    this.pins.push(args);
    return this.faults.run("pin", () => this.pinned);
  }
}
