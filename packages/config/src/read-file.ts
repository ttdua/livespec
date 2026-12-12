import { readFile } from "node:fs/promises";
import { isNotFound } from "./not-found.ts";

/** Reads a text file; a missing file is `""`, any other failure propagates. */
export async function readConfigFile(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isNotFound(error)) return "";
    throw error;
  }
}
