import type { DomainError, DomainEvent, Result } from "@livespec/contracts";
import type { OutboxTables, TransactResult, UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ProjectsTables } from "../store/schema.ts";
import type {
  AppSettings,
  HistoryEntry,
  Holder,
  Project,
  ProjectSettings,
  Versioned,
} from "../domain/values.ts";
import type { ProjectId } from "@livespec/contracts";
import type { WorkflowPackGuard } from "./guard.ts";

export interface ProjectRepository {
  findById(id: ProjectId): Promise<Project | undefined>;
  insert(
    project: Project,
    history: HistoryEntry<ProjectSettings>,
  ): Promise<Result<void, DomainError<"project-exists">>>;
  saveSettings(
    id: ProjectId,
    expectedVersion: number,
    next: Versioned<ProjectSettings>,
    history: HistoryEntry<ProjectSettings>,
  ): Promise<Result<void, DomainError<"settings-conflict">>>;
  /** Deletes the project and its settings history; `false` when the project is absent. */
  remove(id: ProjectId): Promise<boolean>;
  /** Newest version first. */
  history(id: ProjectId): Promise<readonly HistoryEntry<ProjectSettings>[]>;
  /** Ordered by creation time, then id. */
  list(): Promise<readonly Project[]>;
}

export interface AppSettingsRepository {
  get(): Promise<Versioned<AppSettings> | undefined>;
  /** Returns `false`, changing nothing, when settings already exist. */
  insertInitial(
    value: Versioned<AppSettings>,
    history: HistoryEntry<AppSettings>,
  ): Promise<boolean>;
  save(
    expectedVersion: number,
    next: Versioned<AppSettings>,
    history: HistoryEntry<AppSettings>,
  ): Promise<Result<void, DomainError<"settings-conflict">>>;
  /** Newest version first. */
  history(): Promise<readonly HistoryEntry<AppSettings>[]>;
}

export type RepositoryFactory = (db: Kysely<OutboxTables & ProjectsTables>) => {
  projects: ProjectRepository;
  appSettings: AppSettingsRepository;
};

export type SettingsUnit = UnitOfWork<OutboxTables & ProjectsTables, DomainEvent>;

/** Guards of one unit of work: each reads through that unit's transaction. */
export type ProjectGuards = {
  /** Work in progress on the project. */
  holders(projectId: ProjectId): Promise<readonly Holder[]>;
  readonly pack: WorkflowPackGuard;
};

export type GuardedProjectUnits = {
  /**
   * Runs `work` in one unit of work whose `guards` read through the unit's transaction. `work`
   * must use only `unit` and `guards`: any other store access deadlocks.
   */
  transact<T>(
    work: (unit: SettingsUnit, guards: ProjectGuards) => Promise<T>,
  ): Promise<TransactResult<T, DomainEvent>>;
};
