import { constants, mkdir, open } from "node:fs/promises";
import { join } from "node:path";

const READ_AND_APPEND_ITSELF =
  constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW;

/**
 * Append patterns to `<commonDir>/info/exclude`, skipping lines already listed. Creates the folder
 * and the file when missing. Rejects, changing nothing, when the file is a symbolic link.
 */
export async function appendExcludes(
  commonDir: string,
  patterns: readonly string[],
): Promise<void> {
  if (patterns.length === 0) return;
  await mkdir(join(commonDir, "info"), { recursive: true });
  const handle = await open(join(commonDir, "info", "exclude"), READ_AND_APPEND_ITSELF);
  try {
    const current = await handle.readFile("utf8");
    const known = new Set(current.split("\n"));
    const fresh = patterns.filter((pattern) => {
      if (known.has(pattern)) return false;
      known.add(pattern);
      return true;
    });
    if (fresh.length === 0) return;
    const separator = current === "" || current.endsWith("\n") ? "" : "\n";
    await handle.appendFile(`${separator}${fresh.join("\n")}\n`);
  } finally {
    await handle.close();
  }
}
