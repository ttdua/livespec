import { stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { Logger } from "@livespec/contracts";
import { TOOLCHAIN_READS } from "../domain/toolchains.ts";
import { errorCode, errorName } from "../error-name.ts";
import { realPathIfAny, unlessMissing } from "../missing-path.ts";
import { existingPaths, expandHome, readablePaths } from "./existing-paths.ts";
import { isTooWide, sharedFolders } from "./width.ts";

/**
 * What a confined agent reads of this host besides the system's own folders. A path that leads
 * through a link is named both as written and as its real path.
 */
export type HostPaths = {
  /** Folders, and the toolchains' single files. */
  readonly read: readonly string[];
  /** Git's configuration files and the user's ignore and attributes files. */
  readonly readFiles: readonly string[];
};

const GIT_TIMEOUT_MS = 10_000;
const GIT_FILE_LEFT_OUT = "git file left out of the sandbox";
const FILE_ORIGIN = "file:";
const INCLUDE_KEY = /^include(?:if\..*)?\.path$/s;
/** The settings that name the user's own ignore and attributes files, as git lists them. */
const USER_FILE_KEYS: ReadonlySet<string> = new Set(["core.excludesfile", "core.attributesfile"]);
/** The names of those files in git's folder of the user's configuration. */
const USER_FILE_DEFAULTS = ["ignore", "attributes"];
/** Below the home folder: never opened as a whole, although programs are installed in them. */
const SHARED_FOLDERS = [".local", ".cargo", "go"];

/** Where compilers keep their own programs and the C headers, which `nono` leaves closed on Linux. */
const LINUX_COMPILER_FOLDERS = ["/usr/libexec", "/usr/include"];

/** The system folders to read besides the ones `nono` opens itself, as far as they exist. */
export async function systemReads(platform: "darwin" | "linux"): Promise<readonly string[]> {
  return platform === "linux" ? readablePaths(LINUX_COMPILER_FOLDERS, "") : [];
}

/** The files a setting of the configuration `file` makes git read; relative ones only for includes. */
function filesOfSetting(file: string, key: string, value: string, home: string): string[] {
  const named = expandHome(value, home);
  if (INCLUDE_KEY.test(key)) return [resolve(dirname(file), named)];
  return USER_FILE_KEYS.has(key) && isAbsolute(named) ? [named] : [];
}

/** The ignore and attributes files git reads when no setting names others. */
function defaultUserFiles(env: Readonly<Record<string, string | undefined>>): string[] {
  const { HOME: home = "", XDG_CONFIG_HOME: configured = "" } = env;
  const folder = configured === "" ? join(home, ".config") : configured;
  if (!isAbsolute(folder)) return [];
  return USER_FILE_DEFAULTS.map((name) => join(folder, "git", name));
}

/** The files named by the NUL-separated `origin`, `key\nvalue` pairs of `git config`. */
function filesOf(listing: string, home: string): string[] {
  const records = listing.split("\0");
  const files: string[] = [];
  for (let i = 0; i + 1 < records.length; i += 2) {
    const origin = records[i] ?? "";
    if (!origin.startsWith(FILE_ORIGIN)) continue;
    const file = origin.slice(FILE_ORIGIN.length);
    files.push(file);
    const [key = "", ...value] = (records[i + 1] ?? "").split("\n");
    files.push(...filesOfSetting(file, key, value.join("\n"), home));
  }
  return files;
}

/**
 * The files of git's system and global configuration, those they include under any condition among
 * them, and the user's ignore and attributes files, the default ones included; they may be missing.
 * Rejects when git cannot list the configuration.
 */
export async function listGitConfigFiles(
  env: Readonly<Record<string, string | undefined>>,
): Promise<readonly string[]> {
  const args = ["config", "--includes", "--list", "--show-origin", "-z"];
  const proc = Bun.spawn(["git", ...args], {
    cwd: "/",
    env: { ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
    timeout: GIT_TIMEOUT_MS,
    killSignal: "SIGKILL",
  });
  const [listing, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  if (code !== 0) throw new Error("git cannot list its configuration");
  return [...new Set([...filesOf(listing, env.HOME ?? ""), ...defaultUserFiles(env)])];
}

/** Whether `path` leads to a `kind`; a missing path does not. */
async function isA(path: string, kind: "isFile" | "isDirectory"): Promise<boolean> {
  const info = await stat(path).catch(unlessMissing);
  return info?.[kind]() === true;
}

/** Warns with `msg` about an entry that cannot be checked, which is then left out. */
function leaveOut(logger: Logger, msg: string, error: unknown): readonly string[] {
  logger.warn(msg, { code: errorCode(error) });
  return [];
}

/**
 * What `namesOf` answers for all the entries, each once. An entry it rejects for is left out with
 * a warning `msg`, and the others still count.
 */
async function eachOnItsOwn(
  entries: readonly string[],
  namesOf: (entry: string) => Promise<readonly string[]>,
  msg: string,
  logger: Logger,
): Promise<readonly string[]> {
  const found = await Promise.all(
    [...new Set(entries)].map((entry) =>
      namesOf(entry).catch((error: unknown) => leaveOut(logger, msg, error)),
    ),
  );
  return [...new Set(found.flat())];
}

/** The folder that holds the installation of the program whose real file is `file`. */
function installationOf(file: string, home: string, shared: readonly string[]): string {
  const folder = dirname(file);
  const above = dirname(folder);
  return basename(folder) === "bin" && !isTooWide(above, home, shared) ? above : folder;
}

async function installations(
  names: readonly string[],
  o: { home: string; path: string },
  shared: readonly string[],
): Promise<readonly string[]> {
  const located = names.map((name) =>
    isAbsolute(name) ? name : Bun.which(name, { PATH: o.path }),
  );
  const files = await existingPaths(
    located.filter((file) => file !== null),
    o.home,
  );
  return files.map((file) => installationOf(file, o.home, shared));
}

/** The names of the git file, none when there is no such file. */
async function gitFileNames(file: string, home: string): Promise<readonly string[]> {
  const names = await readablePaths([file], home);
  const areFiles = await Promise.all(names.map((name) => isA(name, "isFile")));
  return names.filter((_name, index) => areFiles[index] === true);
}

/** The names of the folders, leaving out every one that either name shows to be too wide. */
async function openable(
  folders: readonly string[],
  home: string,
  shared: readonly string[],
): Promise<readonly string[]> {
  const named = await Promise.all(folders.map((folder) => readablePaths([folder], home)));
  return named.filter((names) => !names.some((name) => isTooWide(name, home, shared))).flat();
}

/** The name of a command given by a path that leads through a link, else nothing. */
async function linkedCommand(command: string): Promise<readonly string[]> {
  if (!isAbsolute(command)) return [];
  const names = await readablePaths([command], "");
  return names.length > 1 ? names.slice(0, 1) : [];
}

/**
 * Git's configuration file below `.config`, when a link leads there and the file is missing: git
 * stops unless it may follow that link to find that there is nothing. Rejects when the way there
 * cannot be checked.
 */
async function missingBehindLink(home: string): Promise<readonly string[]> {
  const file = join(home, ".config/git/config");
  for (let found = file; found !== home; found = dirname(found)) {
    const real = await realPathIfAny(found);
    if (real !== undefined) return found === file || real === found ? [] : [file];
  }
  return [];
}

/** The names of the folders of `path` that may be opened. */
const pathFolders = (
  path: string,
  home: string,
  shared: readonly string[],
  logger: Logger,
): Promise<readonly string[]> =>
  eachOnItsOwn(
    path.split(":").filter(isAbsolute),
    async (folder) => ((await isA(folder, "isDirectory")) ? openable([folder], home, shared) : []),
    "folder of PATH left out of the sandbox",
    logger,
  );

/** The names of git's files that exist, and of its configuration file a link leads away from. */
async function gitFiles(
  home: string,
  gitConfigFiles: () => Promise<readonly string[]>,
  logger: Logger,
): Promise<readonly string[]> {
  const listed = await gitConfigFiles().catch((error: unknown): readonly string[] => {
    logger.warn("git files left out of the sandbox", { error: errorName(error) });
    return [];
  });
  const found = await eachOnItsOwn(
    listed,
    (file) => gitFileNames(file, home),
    GIT_FILE_LEFT_OUT,
    logger,
  );
  const behindLink = await missingBehindLink(home).catch((error: unknown) =>
    leaveOut(logger, GIT_FILE_LEFT_OUT, error),
  );
  return [...found, ...behindLink];
}

/**
 * The folders of `path`, the installations of `command` and of `node`, the toolchain folders and
 * git's files that `gitConfigFiles` names, as far as they exist. `home` must be real. A folder of
 * `path` or a git file that cannot be checked is left out with a warning, and so are all git files
 * when they cannot be listed. Rejects when any other path cannot be checked.
 */
export async function hostPaths(o: {
  home: string;
  path: string;
  command: string;
  gitConfigFiles(): Promise<readonly string[]>;
  logger: Logger;
}): Promise<HostPaths> {
  const shared = await sharedFolders(o.home, SHARED_FOLDERS);
  const onPath = await pathFolders(o.path, o.home, shared, o.logger);
  const installed = await installations([o.command, "node"], o, shared);
  const toolchains = TOOLCHAIN_READS.map((path) => expandHome(path, o.home));
  const opened = await openable([...installed, ...toolchains], o.home, shared);
  return {
    read: [...new Set([...(await linkedCommand(o.command)), ...onPath, ...opened])],
    readFiles: await gitFiles(o.home, () => o.gitConfigFiles(), o.logger),
  };
}
