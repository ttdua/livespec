/** Row of `projects`. Times are epoch milliseconds, `settings` is JSON text. */
export interface ProjectsTable {
  id: string;
  forge: string;
  host: string;
  owner: string;
  name: string;
  integration_branch: string;
  clone_path: string;
  created_at: number;
  settings_version: number;
  settings: string;
}

export interface ProjectSettingsVersionsTable {
  project_id: string;
  version: number;
  settings: string;
  /** JSON array of dotted setting paths. */
  changed: string;
  changed_at: number;
}

export interface AppSettingsTable {
  /** Always 1: there is a single row. */
  id: number;
  version: number;
  settings: string;
}

export interface AppSettingsVersionsTable {
  version: number;
  settings: string;
  changed: string;
  changed_at: number;
}

export interface ProjectsTables {
  projects: ProjectsTable;
  project_settings_versions: ProjectSettingsVersionsTable;
  app_settings: AppSettingsTable;
  app_settings_versions: AppSettingsVersionsTable;
}
