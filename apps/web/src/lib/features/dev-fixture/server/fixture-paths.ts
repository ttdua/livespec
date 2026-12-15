import { join } from "node:path";

/** A path outside every skill folder root (home included) on any machine; it need not exist. */
const OUTSIDE_FOLDER = "/etc/livespec-fixture-outside";

export type FixturePaths = {
  /** Folder under which the fixture skill folders live; passed as an extra allowed root. */
  skillsRoot: string;
  pair: string;
  empty: string;
  rows: string;
  outside: string;
};

/** The fixed fixture paths of a data dir, so recorded journey goals stay stable. */
export function fixturePaths(dataDir: string): FixturePaths {
  const skillsRoot = join(dataDir, "fixture-skills");
  return {
    skillsRoot,
    pair: join(skillsRoot, "pair"),
    empty: join(skillsRoot, "empty"),
    rows: join(skillsRoot, "rows"),
    outside: OUTSIDE_FOLDER,
  };
}
