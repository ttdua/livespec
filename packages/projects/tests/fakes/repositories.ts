import { domainError, err, ok, type ProjectId } from "@livespec/contracts";
import type {
  AppSettings,
  HistoryEntry,
  Project,
  ProjectSettings,
  Versioned,
} from "../../src/domain/values.ts";
import type { AppSettingsRepository, ProjectRepository } from "../../src/server/ports.ts";

const copy = <T>(value: T): T => structuredClone(value);

/** Shared in-memory state; every `for()` call sees the same data and ignores the transaction. */
export class InMemoryRepositories {
  private readonly projects = new Map<string, Project>();
  private readonly projectHistory = new Map<string, HistoryEntry<ProjectSettings>[]>();
  private app: Versioned<AppSettings> | undefined;
  private readonly appHistory: HistoryEntry<AppSettings>[] = [];

  for(_db?: unknown): { projects: ProjectRepository; appSettings: AppSettingsRepository } {
    return { projects: this.projectRepository(), appSettings: this.appSettingsRepository() };
  }

  private projectRepository(): ProjectRepository {
    return {
      findById: async (id) => {
        const project = this.projects.get(id);
        return project === undefined ? undefined : copy(project);
      },
      insert: async (project, history) => {
        if (this.projects.has(project.id)) throw new Error(`duplicate project id ${project.id}`);
        const { host, owner, name } = project.repo;
        const taken = [...this.projects.values()].some(
          (p) => p.repo.host === host && p.repo.owner === owner && p.repo.name === name,
        );
        if (taken)
          return err(
            domainError("project-exists", `project ${host}/${owner}/${name} already exists`),
          );
        this.projects.set(project.id, copy(project));
        this.projectHistory.set(project.id, [copy(history)]);
        return ok(undefined);
      },
      saveSettings: async (id, expectedVersion, next, history) => {
        const project = this.projects.get(id);
        if (project === undefined || project.settings.version !== expectedVersion) {
          return err(
            domainError("settings-conflict", `settings of project ${id} changed concurrently`),
          );
        }
        this.projects.set(id, copy({ ...project, settings: next }));
        this.projectHistory.get(id)?.push(copy(history));
        return ok(undefined);
      },
      remove: async (id) => {
        this.projectHistory.delete(id);
        return this.projects.delete(id);
      },
      history: async (id: ProjectId) =>
        copy([...(this.projectHistory.get(id) ?? [])].toSorted((a, b) => b.version - a.version)),
      list: async () =>
        copy(
          [...this.projects.values()].toSorted(
            (a, b) =>
              a.createdAt.getTime() - b.createdAt.getTime() ||
              (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
          ),
        ),
    };
  }

  private appSettingsRepository(): AppSettingsRepository {
    return {
      get: async () => (this.app === undefined ? undefined : copy(this.app)),
      insertInitial: async (value, history) => {
        if (this.app !== undefined) return false;
        this.app = copy(value);
        this.appHistory.push(copy(history));
        return true;
      },
      save: async (expectedVersion, next, history) => {
        if (this.app === undefined || this.app.version !== expectedVersion) {
          return err(domainError("settings-conflict", "app settings changed concurrently"));
        }
        this.app = copy(next);
        this.appHistory.push(copy(history));
        return ok(undefined);
      },
      history: async () => copy([...this.appHistory].toSorted((a, b) => b.version - a.version)),
    };
  }
}
