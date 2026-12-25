import type { FormIssue, SettingsIssue } from "./messages.ts";

/** The folders of a text with one path per line: trimmed, blank lines dropped. */
export function toFolders(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** The text of the folders field: one path per line. */
export function toLines(folders: readonly string[]): string {
  return folders.join("\n");
}

/**
 * Issues of a refused list as issues of the `folders` field; an issue about one entry starts with
 * that entry of `folders`.
 */
export function folderIssues(
  folders: readonly string[],
  issues: readonly SettingsIssue[],
): FormIssue[] {
  return issues.map(({ path, message }) => {
    const folder = folders[Number(path.split(".").at(-1))];
    return { path: ["folders"], message: folder === undefined ? message : `${folder}: ${message}` };
  });
}
