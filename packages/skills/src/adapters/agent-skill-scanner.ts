import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { MAX_FRONT_MATTER_BYTES, type SkillCodec } from "../domain/values.ts";
import { parseSkill } from "../domain/skill-format.ts";
import type { AgentSkillScanner } from "../ports.ts";

const HOME_DIRS = [".pi/agent/skills", ".agents/skills", ".claude/skills"];
const WORKTREE_DIRS = [".pi/skills", ".agents/skills", ".claude/skills"];

const orNull = <T>(p: Promise<T>) => p.catch(() => null);

async function frontMatterName(dir: string, codec: SkillCodec): Promise<string | null> {
  const file = join(dir, "SKILL.md");
  const info = await orNull(stat(file));
  if (info === null || !info.isFile() || info.size > MAX_FRONT_MATTER_BYTES) return null;
  const bytes = await orNull(readFile(file));
  if (bytes === null) return null;
  const parsed = parseSkill(dir, [{ path: "SKILL.md", bytes: new Uint8Array(bytes) }], codec);
  return parsed.ok ? parsed.value.name : null;
}

async function scanFolder(
  folder: string,
  realRoot: string,
  codec: SkillCodec,
  into: Set<string>,
): Promise<void> {
  const entries = await orNull(readdir(folder));
  for (const entry of entries ?? []) {
    const path = join(folder, entry);
    const info = await orNull(stat(path));
    if (info === null || !info.isDirectory()) continue;
    const real = await orNull(realpath(path));
    if (real === null || real === realRoot || real.startsWith(realRoot + sep)) continue;
    into.add(entry);
    const name = await frontMatterName(path, codec);
    if (name !== null && name !== "") into.add(name);
  }
}

export function fsAgentSkillScanner(opts: {
  home: string;
  skillsRoot: string;
  codec: SkillCodec;
}): AgentSkillScanner {
  return {
    async names({ worktreeDir }) {
      const realRoot = (await orNull(realpath(opts.skillsRoot))) ?? opts.skillsRoot;
      const folders = [
        ...HOME_DIRS.map((d) => join(opts.home, d)),
        ...(worktreeDir !== undefined && worktreeDir !== ""
          ? WORKTREE_DIRS.map((d) => join(worktreeDir, d))
          : []),
      ];
      const names = new Set<string>();
      for (const folder of folders) {
        try {
          await scanFolder(folder, realRoot, opts.codec, names);
        } catch {
          // an unreadable folder contributes no names
        }
      }
      return names;
    },
  };
}
