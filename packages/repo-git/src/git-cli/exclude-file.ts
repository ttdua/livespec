import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode } from "./fs-errors.ts";

async function readOrEmpty(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return "";
    throw error;
  }
}

/** Append patterns to `<commonDir>/info/exclude`, skipping lines already listed. */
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
  await appendFile(path, `${separator}${fresh.join("\n")}\n`);
}
