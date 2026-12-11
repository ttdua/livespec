import type { Async, SessionRole } from "@livespec/contracts";
import type {
  FetchErrorCode,
  LinkResult,
  SkillLinkSpec,
  Snapshot,
  SnapshotFile,
  SourceSpec,
} from "./domain/values.ts";

export type PackSkill = Readonly<{
  name: string;
  description: string;
  files: readonly SnapshotFile[];
}>;

export type PackSkills = {
  skillsFor(q: {
    packVersionId: string;
    phaseId: string;
    role: SessionRole;
  }): Async<readonly PackSkill[], "not-found">;
};

export type SourceFetcher = { fetch(spec: SourceSpec): Async<Snapshot, FetchErrorCode> };

export type Materialiser = {
  ensure(v: { name: string; contentHash: string; files: readonly SnapshotFile[] }): Promise<string>;
};

export type LinkState = "free" | "ours" | "stale" | "occupied" | "blocked";

export type SkillLinks = {
  isDirectory(path: string): Promise<boolean>;
  inspect(spec: SkillLinkSpec): Promise<LinkState>;
  link(spec: SkillLinkSpec): Promise<LinkResult>;
};

export type LinkExcludes = {
  add(worktreeDir: string, patterns: readonly string[]): Async<void, "failed">;
};

export type AgentSkillScanner = {
  names(q: { worktreeDir?: string }): Promise<ReadonlySet<string>>;
};
