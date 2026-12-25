import type {
  Async,
  ChangeId,
  ForgePort,
  PhaseKind,
  ProjectId,
  RepoRef,
  RequestId,
} from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { Shipment } from "../domain/shipment.ts";
import type { ShippingTables } from "../store/schema.ts";

/** Stored shipments, at most one per change. */
export type ShipmentRepository = {
  get(id: ChangeId): Promise<Shipment | undefined>;
  /** In change id order, with one query. */
  byProject(p: ProjectId): Promise<readonly Shipment[]>;
  /** In change id order. */
  inStages(stages: readonly Shipment["stage"][]): Promise<readonly Shipment[]>;
  insert(s: Shipment): Promise<void>;
  /** Replaces the shipment if the stored version is `expectedVersion`; `false` writes nothing. */
  save(s: Shipment, expectedVersion: number): Promise<boolean>;
};

export type ShipmentRepositoryFactory = (db: Kysely<ShippingTables>) => ShipmentRepository;

export type ShipChange = Readonly<{
  id: ChangeId;
  projectId: ProjectId;
  name: string;
  summary: string;
  fromShaping: boolean;
  version: number;
  stage: "not-started" | "started" | "merged" | "abandoned";
  phase?: Readonly<{ id: string; kind: PhaseKind; iteration: number }>;
}>;

export type ShipChanges = {
  get(id: ChangeId): Promise<ShipChange | undefined>;
  ofProject(id: ProjectId): Promise<readonly ShipChange[]>;
  /** Started, open changes of every project in a phase of kind `ship`. */
  inShip(): Promise<readonly ShipChange[]>;
  mergeIssues(
    id: ChangeId,
  ): Async<readonly { code: string; message: string; subject?: string }[], string>;
  recordMerge(id: ChangeId, sha: string): Async<void, string>;
};

export type ShipGates = {
  approved(id: ChangeId, phaseId: string, iteration: number): Promise<RequestId | undefined>;
};

export type ShipDocs = {
  deltaLines(p: ProjectId, id: ChangeId): Promise<readonly string[]>;
};

export type ShipRepo = {
  /** Head of the change branch in the main clone; `not-found` when the branch is gone. Needs no worktree. */
  head(id: ChangeId): Async<string, string>;
  /** Whether the change worktree has no uncommitted change. */
  clean(id: ChangeId): Async<boolean, string>;
  /** Whether the branch holds a commit after `since` that is not our export commit. */
  hasOtherCommits(id: ChangeId, since: string): Async<boolean, string>;
  /**
   * Whether the commit `mergeSha`, a merge or one of the branch, holds the work of `head`, after a
   * fetch. `not-found` only when the clone does not know one of them; a failed fetch or check and a
   * removed change or project have another code.
   */
  holdsWork(id: ChangeId, mergeSha: string, head: string): Async<boolean, string>;
  exportAndPush(id: ChangeId): Async<void, string>;
  /** Fast-forwards the main clone, then tells whether it contains `sha`; a commit the clone does not have is `contains: false`. */
  updateMain(id: ChangeId, sha: string): Async<{ contains: boolean }, string>;
  removeLocal(id: ChangeId, mergedHead: string): Async<"removed" | "kept", string>;
};

/** The forge repository of a project and its integration branch. */
export type ForgeTarget = { forge: ForgePort; repo: RepoRef; base: string };

/** `not-found` means that the project was removed. */
export type ShipForge = { forProject(p: ProjectId): Async<ForgeTarget, string> };

export type ShipIssueLinks = {
  linked(p: ProjectId): Promise<ReadonlyMap<ChangeId, readonly number[]>>;
};
