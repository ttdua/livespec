import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FixturePaths } from "./fixture-paths.ts";
import { rowSkillName } from "./fixture-mcp.ts";

const skillText = (name: string, description: string): string =>
  `---\nname: ${name}\ndescription: ${description}\n---\n# ${name}\n`;

async function writeSkill(folder: string, name: string, description: string): Promise<void> {
  await mkdir(join(folder, name), { recursive: true });
  await writeFile(join(folder, name, "SKILL.md"), skillText(name, description));
}

/** Writes the original content of `pair` (skills `fixture-a`, `fixture-b`) and an empty `empty`. */
export async function writePairFolders(paths: FixturePaths): Promise<void> {
  await rm(paths.pair, { recursive: true, force: true });
  await writeSkill(paths.pair, "fixture-a", "First fixture skill");
  await writeSkill(paths.pair, "fixture-b", "Second fixture skill");
  await rm(paths.empty, { recursive: true, force: true });
  await mkdir(paths.empty, { recursive: true });
}

/** Edits `fixture-a/SKILL.md` on disk, so the next update of `pair` adds a version. */
export async function changeFixtureA(paths: FixturePaths): Promise<void> {
  await writeSkill(paths.pair, "fixture-a", "First fixture skill, edited");
}

/** Writes `count` bulk skills into `rows`, replacing what it held. */
export async function writeRowsFolder(paths: FixturePaths, count: number): Promise<void> {
  await rm(paths.rows, { recursive: true, force: true });
  await mkdir(paths.rows, { recursive: true });
  for (let n = 1; n <= count; n++) await writeSkill(paths.rows, rowSkillName(n), "Bulk skill");
}

/** Removes every fixture folder. */
export async function removeFixtureFolders(paths: FixturePaths): Promise<void> {
  await rm(paths.skillsRoot, { recursive: true, force: true });
}
