import { realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { TOOLCHAIN_READS } from "../domain/toolchains.ts";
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

async function only(paths: readonly string[], kind: "isFile" | "isDirectory") {
  const found = await Promise.all(
    paths.map(async (path) => {
      const info = await stat(path).catch(() => undefined);
      return info?.[kind]() === true ? path : undefined;
    }),
  );
  return found.filter((path) => path !== undefined);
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
 * stops unless it may follow that link to find that there is nothing.
 */
async function missingBehindLink(home: string): Promise<readonly string[]> {
  const file = join(home, ".config/git/config");
  for (let found = file; found !== home; found = dirname(found)) {
    const real = await realpath(found).catch(() => undefined);
    if (real !== undefined) return found === file || real === found ? [] : [file];
  }
  return [];
}

/**
 * The folders of `path`, the installations of `command` and of `node`, the toolchain folders and
 * git's files that `gitConfigFiles` names, as far as they exist. `home` must be real.
 */
export async function hostPaths(o: {
  home: string;
  path: string;
  command: string;
  gitConfigFiles(): Promise<readonly string[]>;
}): Promise<HostPaths> {
  const onPath = await only(o.path.split(":").filter(isAbsolute), "isDirectory");
  const shared = await sharedFolders(o.home, SHARED_FOLDERS);
  const installed = await installations([o.command, "node"], o, shared);
  const toolchains = TOOLCHAIN_READS.map((path) => expandHome(path, o.home));
  const opened = await openable([...onPath, ...installed, ...toolchains], o.home, shared);
  const gitFiles = await o.gitConfigFiles().catch((): readonly string[] => []);
  const configs = await only(await readablePaths(gitFiles, o.home), "isFile");
  return {
    read: [...new Set([...(await linkedCommand(o.command)), ...opened])],
    readFiles: [...configs, ...(await missingBehindLink(o.home))],
  };
}
