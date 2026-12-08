import { lstat, symlink } from "node:fs/promises";
import { join } from "node:path";

export const DEPENDENCY_FOLDERS = ["node_modules", ".venv", "vendor"] as const;

export interface DependencyLinker {
  /** Symlinks `to/<name>` to `from/<name>` when present in `from` and absent in `to`. */
  link(from: string, to: string, names: readonly string[]): Promise<readonly string[]>;
}

const exists = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    () => false,
  );

export const fsDependencyLinker: DependencyLinker = {
  async link(from, to, names) {
    const linked: string[] = [];
    for (const name of names) {
      if (!(await exists(join(from, name))) || (await exists(join(to, name)))) continue;
      await symlink(join(from, name), join(to, name));
      linked.push(name);
    }
    return linked;
  },
};

/** Fake: records calls, links nothing. */
export class RecordingDependencyLinker implements DependencyLinker {
  readonly calls: { from: string; to: string; names: readonly string[] }[] = [];

  async link(from: string, to: string, names: readonly string[]): Promise<readonly string[]> {
    this.calls.push({ from, to, names });
    return [];
  }
}
