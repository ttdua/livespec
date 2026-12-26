import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import type { Logger } from "@livespec/contracts";
import { MAX_FRONT_MATTER_BYTES, type SkillCodec } from "../domain/values.ts";
import { parseSkill } from "../domain/skill-format.ts";
import type { AgentSkillScanner } from "../ports.ts";
import { errnoCode, isMissing } from "./fs-util.ts";

const HOME_DIRS = [".pi/agent/skills", ".agents/skills", ".claude/skills"];
const WORKTREE_DIRS = [".pi/skills", ".agents/skills", ".claude/skills"];

type Report = (error: unknown) => void;

const reportUnread =
  (logger: Logger, folder: string): Report =>
  (error) =>
    logger.warn("agent skills not read", { folder, code: errnoCode(error) });

/** The result of `read`, or null when it fails; a failure other than a missing path is reported. */
const orNull = <T>(read: Promise<T>, report: Report) =>
  read.catch((error: unknown) => {
    if (!isMissing(error)) report(error);
    return null;
  });

async function frontMatterName(
  dir: string,
  codec: SkillCodec,
  report: Report,
): Promise<string | null> {
  const file = join(dir, "SKILL.md");
  const info = await orNull(stat(file), report);
  if (info === null || !info.isFile() || info.size > MAX_FRONT_MATTER_BYTES) return null;
  const bytes = await orNull(readFile(file), report);
  if (bytes === null) return null;
  const parsed = parseSkill(dir, [{ path: "SKILL.md", bytes: new Uint8Array(bytes) }], codec);
  return parsed.ok ? parsed.value.name : null;
}

async function scanFolder(
  folder: string,
  realRoot: string,
  codec: SkillCodec,
  into: Set<string>,
  report: Report,
): Promise<void> {
  const entries = await orNull(readdir(folder), report);
  for (const entry of entries ?? []) {
    const path = join(folder, entry);
    const info = await orNull(stat(path), report);
    if (info === null || !info.isDirectory()) continue;
    const real = await orNull(realpath(path), report);
    if (real === null || real === realRoot || real.startsWith(realRoot + sep)) continue;
    into.add(entry);
    const name = await frontMatterName(path, codec, report);
    if (name !== null && name !== "") into.add(name);
  }
}

/** The agent's skill folders, each with the path-free label its warnings carry. */
function agentFolders(home: string, worktreeDir: string | undefined) {
  const labelled = (scope: string, base: string, dirs: readonly string[]) =>
    dirs.map((d) => ({ path: join(base, d), label: `${scope} ${d}` }));
  return [
    ...labelled("home", home, HOME_DIRS),
    ...(worktreeDir !== undefined && worktreeDir !== ""
      ? labelled("worktree", worktreeDir, WORKTREE_DIRS)
      : []),
  ];
}

/**
 * Collects skill names from the agent's own folders under `home` and the worktree.
 * An entry that cannot be read is left out, apart from a readable folder name, and logged as a warning.
 */
export function fsAgentSkillScanner(opts: {
  home: string;
  skillsRoot: string;
  codec: SkillCodec;
  logger: Logger;
}): AgentSkillScanner {
  return {
    async names({ worktreeDir }) {
      const realRoot =
        (await orNull(realpath(opts.skillsRoot), reportUnread(opts.logger, "skills root"))) ??
        opts.skillsRoot;
      const names = new Set<string>();
      for (const { path, label } of agentFolders(opts.home, worktreeDir)) {
        const report = reportUnread(opts.logger, label);
        try {
          await scanFolder(path, realRoot, opts.codec, names, report);
        } catch (error) {
          report(error);
        }
      }
      return names;
    },
  };
}
