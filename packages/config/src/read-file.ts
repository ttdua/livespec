import { readFile } from "node:fs/promises";

/** Reads a text file; a missing file is `""`, any other failure propagates. */
export async function readConfigFile(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}
