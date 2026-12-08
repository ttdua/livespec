import type { DomainError, SessionRole, PhaseKind } from "@livespec/contracts";
import type { AgentId, ProjectId, SessionId } from "@livespec/contracts";
import type { SkillDelivery } from "@livespec/model-pools";

export const MAX_SKILL_FILES = 500;
export const MAX_SKILL_BYTES = 5 * 1024 * 1024;
export const MAX_SOURCE_BYTES = 30 * 1024 * 1024;
export const MAX_SOURCE_FILES = 10_000;
export const MAX_NAME_LENGTH = 64;
export const MAX_DESCRIPTION_LENGTH = 1024;
export const MAX_FRONT_MATTER_BYTES = 64 * 1024;
export const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const LINK_DIRS = [".agents/skills", ".claude/skills"] as const;

export type SourceSpec =
  | { kind: "git"; url: string; ref: string }
  | { kind: "folder"; path: string };

export type SnapshotFile = Readonly<{ path: string; bytes: Uint8Array }>;
export type Snapshot = Readonly<{ revision: string | null; files: readonly SnapshotFile[] }>;
export type FetchErrorCode = "unreachable" | "not-found" | "too-large" | "invalid-source";

export type ParsedSkill = Readonly<{
  name: string;
  description: string;
  dir: string;
  files: readonly SnapshotFile[];
  contentHash: string;
}>;

export type SkillIssue = { path: string; message: string };
export type InvalidSkill = DomainError<"invalid-skill"> & {
  details: { issues: readonly SkillIssue[] };
};

export type SkillCodec = Readonly<{
  sha256(bytes: Uint8Array): string;
  parseYaml(text: string): unknown;
}>;

export type SkillKind = "shared" | "workflow";

export type SourceRecord = Readonly<{
  id: number;
  spec: SourceSpec;
  revision: string;
  fetchedAt: Date;
}>;
export type SkillRecord = Readonly<{
  name: string;
  description: string;
  kind: "shared";
  sourceId: number;
  latestVersion: number;
  orphaned: boolean;
}>;
export type SkillVersion = Readonly<{
  name: string;
  version: number;
  contentHash: string;
  revision: string;
  fetchedAt: Date;
}>;

export type UpdateDiff = Readonly<{
  added: readonly string[];
  updated: readonly string[];
  unchanged: readonly string[];
  orphaned: readonly string[];
  restored: readonly string[];
}>;
export type UpdateResult = UpdateDiff & { status: "updated" | "already-up-to-date" };

export type ProjectSkillSetting = Readonly<{
  name: string;
  enabled: boolean;
  roles: readonly SessionRole[] | null;
  phaseKinds: readonly PhaseKind[] | null;
}>;
export type SettingInput = {
  enabled: boolean;
  roles?: readonly string[] | null;
  phaseKinds?: readonly string[] | null;
};

export type SetCandidate = Readonly<{
  name: string;
  kind: SkillKind;
  version: number | null;
  contentHash: string;
}>;
export type ResolvedSet = Readonly<{
  skills: readonly SetCandidate[];
  shadowed: readonly SetCandidate[];
}>;

export type ItemOutcome = "delivered" | "not-delivered";
export type ItemReason = "shadowed-by-pack" | "path-exists" | "link-failed";

export type DeliveryItem = Readonly<{
  position: number;
  name: string;
  kind: SkillKind;
  version: number | null;
  contentHash: string;
  path: string | null;
  outcome: ItemOutcome;
  reason: ItemReason | null;
}>;
export type DeliveryWarning = Readonly<{
  code: "skill-collision" | "path-exists" | "link-failed";
  skill: string;
  path?: string;
}>;
export type DeliveryRecord = Readonly<{
  sessionId: SessionId;
  projectId: ProjectId;
  agentId: AgentId;
  role: SessionRole;
  phaseKind: PhaseKind | null;
  packVersionId: string | null;
  method: SkillDelivery;
  worktreeDir: string | null;
  createdAt: Date;
  items: readonly DeliveryItem[];
  warnings: readonly DeliveryWarning[];
}>;
export type PrepareRequest = Readonly<{
  sessionId: SessionId;
  projectId: ProjectId;
  agentId: AgentId;
  role: SessionRole;
  phaseKind?: PhaseKind;
  pack?: { versionId: string; phaseId: string };
  delivery: SkillDelivery;
  worktreeDir?: string;
}>;
export type SkillLinkSpec = Readonly<{
  skill: string;
  linkPath: string;
  target: string;
  excludePattern: string;
}>;
export type PreparedSession = Readonly<{
  record: DeliveryRecord;
  skillPaths: readonly string[];
  links: readonly SkillLinkSpec[];
  inlineText: string;
}>;
export type LinkResult = "created" | "in-place" | "path-exists" | "link-failed";
