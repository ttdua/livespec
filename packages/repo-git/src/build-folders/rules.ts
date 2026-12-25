const WELL_KNOWN_OUTPUTS: ReadonlySet<string> = new Set([
  "target",
  "dist",
  "build",
  "out",
  "coverage",
]);
const DEPENDENCY_FOLDERS: ReadonlySet<string> = new Set([
  "node_modules",
  ".venv",
  "venv",
  "vendor",
]);
const DOT_BUILD_FOLDERS: ReadonlySet<string> = new Set([
  ".svelte-kit",
  ".next",
  ".nuxt",
  ".output",
  ".turbo",
  ".gradle",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".zig-cache",
]);
const NOT_PLAIN = /[*?[\\]/;

function plainFolder(line: string): string | undefined {
  const pattern = line.replace(/\r$/, "").replace(/ +$/, "");
  if (pattern.startsWith("#") || pattern.startsWith("!") || NOT_PLAIN.test(pattern)) {
    return undefined;
  }
  const anchored = pattern.replace(/^\//, "");
  const path = anchored.replace(/\/$/, "");
  const isFolder = path !== anchored || WELL_KNOWN_OUTPUTS.has(path);
  const isBelow = path.split("/").every((name) => name !== "" && name !== "." && name !== "..");
  return isFolder && isBelow ? path : undefined;
}

/** Folders a `.gitignore` names plainly, relative to its own folder, in file order. */
export function plainFolders(gitignore: string): readonly string[] {
  return gitignore
    .replace(/^\uFEFF/, "")
    .split("\n")
    .map(plainFolder)
    .filter((folder) => folder !== undefined);
}

/** Whether the name rules keep `folder`, relative to the worktree, closed. */
export function isLeftClosed(folder: string): boolean {
  return folder
    .toLowerCase()
    .split("/")
    .some(
      (name) =>
        DEPENDENCY_FOLDERS.has(name) || (name.startsWith(".") && !DOT_BUILD_FOLDERS.has(name)),
    );
}
