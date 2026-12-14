/** The minimum git version, the minimum of `@livespec/repo-git`. */
export const MIN_GIT = { major: 2, minor: 32 } as const;

export type GitReport =
  | { status: "ok"; version: string }
  | { status: "missing"; command?: string }
  | { status: "too-old"; version: string; command?: string };

export type EnvironmentReport = { git: GitReport };

function installCommand(
  platform: NodeJS.Platform,
  verb: "install" | "upgrade",
): string | undefined {
  if (platform === "darwin") return `brew ${verb} git`;
  if (platform === "linux") return "sudo apt-get install git";
  return undefined;
}

const withCommand = (command: string | undefined) => (command === undefined ? {} : { command });

/** Turns `git --version` output (or `null` when git cannot run) into the report shown to the user. */
export function environmentReport(
  output: string | null,
  platform: NodeJS.Platform,
): EnvironmentReport {
  const match = output === null ? null : /(\d+)\.(\d+)(?:\.\d+)?/.exec(output);
  if (match === null) {
    return { git: { status: "missing", ...withCommand(installCommand(platform, "install")) } };
  }
  const version = match[0];
  const [major = 0, minor = 0] = [Number(match[1]), Number(match[2])];
  const current = major > MIN_GIT.major || (major === MIN_GIT.major && minor >= MIN_GIT.minor);
  return current
    ? { git: { status: "ok", version } }
    : { git: { status: "too-old", version, ...withCommand(installCommand(platform, "upgrade")) } };
}
