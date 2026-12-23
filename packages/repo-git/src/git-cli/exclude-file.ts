import { constants, mkdir, open } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode } from "./fs-errors.ts";

const READ_ITSELF = constants.O_RDONLY | constants.O_NOFOLLOW;
const APPEND_ITSELF =
  constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW;

async function readOrEmpty(path: string): Promise<string> {
  try {
    const handle = await open(path, READ_ITSELF);
    try {
      return await handle.readFile("utf8");
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return "";
    throw error;
  }
}

async function append(path: string, text: string): Promise<void> {
  const handle = await open(path, APPEND_ITSELF);
  try {
    await handle.appendFile(text);
  } finally {
    await handle.close();
  }
}

/**
 * Append patterns to `<commonDir>/info/exclude`, skipping lines already listed. Creates the folder
 * and the file when missing. Writes nothing when no pattern is new. Rejects, changing nothing,
 * when the file is a symbolic link.
 */
export async function appendExcludes(
  commonDir: string,
  patterns: readonly string[],
): Promise<void> {
  const path = join(commonDir, "info", "exclude");
  const current = await readOrEmpty(path);
  const known = new Set(current.split("\n"));
  const fresh = patterns.filter((pattern) => {
    if (known.has(pattern)) return false;
    known.add(pattern);
    return true;
  });
  if (fresh.length === 0) return;
  await mkdir(join(commonDir, "info"), { recursive: true });
  const separator = current === "" || current.endsWith("\n") ? "" : "\n";
  await append(path, `${separator}${fresh.join("\n")}\n`);
}
