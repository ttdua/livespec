import { join } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";
import type { SandboxAccess } from "../domain/sandbox-access.ts";
import { isWithin } from "./confinement.ts";
import { expandHome } from "./existing-paths.ts";
import type { HostPaths } from "./host-paths.ts";
import { SandboxRefusal } from "./refusal.ts";

/** The JSON object of a `nono` profile file, as far as livespec writes one. */
export type NonoProfile = {
  readonly meta: { readonly name: string; readonly version: string };
  readonly extends: "default";
  readonly groups: { readonly exclude: readonly string[] };
  readonly filesystem: {
    readonly allow: readonly string[];
    readonly allow_file: readonly string[];
    readonly read: readonly string[];
    readonly read_file: readonly string[];
    readonly bypass_protection: readonly string[];
  };
  readonly unsafe_macos_seatbelt_rules?: readonly string[];
};

/** The keychain folder, relative to the home folder. */
export const KEYCHAIN_FOLDER = "Library/Keychains";

/** The default profile's groups that block commands by name; every profile leaves them out. */
const COMMAND_BLOCKLISTS = [
  "dangerous_commands",
  "dangerous_commands_macos",
  "dangerous_commands_linux",
];
const RUN_PS_UNSANDBOXED = '(allow process-exec (with no-sandbox) (literal "/bin/ps"))';

const hasControlCharacter = (path: string) => /\p{Cc}/u.test(path);
const ruleString = (path: string) => `"${path.replaceAll(/["\\]/g, "\\$&")}"`;
const writeRule = (folders: readonly string[]) =>
  `(allow file-write* ${folders.map((f) => `(subpath ${ruleString(f)})`).join(" ")})`;
const unlinkRule = (folders: readonly string[]) =>
  `(deny file-write-unlink ${folders.map((f) => `(literal ${ruleString(f)})`).join(" ")})`;

type FolderGrants = Pick<NonoProfile["filesystem"], "allow" | "read">;

/**
 * The grants for the confinement's writable folders. On macOS a rule opens them for writing under
 * their exact path, so one that is a link by the time `nono` starts opens nothing; here they are
 * only read, as far as no locked path makes them readable.
 */
function writableFolderGrants(platform: "darwin" | "linux", c: SessionConfinement): FolderGrants {
  if (platform === "linux") return { allow: c.writablePaths, read: [] };
  const isReadable = (path: string) => c.lockedPaths.some((locked) => isWithin(path, locked));
  return { allow: [], read: c.writablePaths.filter((path) => !isReadable(path)) };
}

/** The rules of a macOS profile; the last one that matches wins, so the pins come last. */
const macosRules = (writable: readonly string[], opened: readonly string[]) => [
  RUN_PS_UNSANDBOXED,
  ...(writable.length > 0 ? [writeRule(writable)] : []),
  unlinkRule(opened),
];

/**
 * The profile that confines one agent process: everything `confinement`, `access` and `host` name,
 * with `~/` expanded to `home`. Pure. Throws a `SandboxRefusal` for a path holding a control
 * character.
 */
export function nonoProfile(i: {
  platform: "darwin" | "linux";
  home: string;
  confinement: SessionConfinement;
  access: SandboxAccess;
  host: HostPaths;
}): NonoProfile {
  const { confinement: c, access, host } = i;
  const expanded = (paths: readonly string[]) => paths.map((p) => expandHome(p, i.home));
  const keychain =
    i.platform === "darwin" && access.keychain ? [join(i.home, KEYCHAIN_FOLDER)] : [];
  const state = [...expanded(access.write), ...keychain];
  const granted = writableFolderGrants(i.platform, c);
  const filesystem = {
    allow: [c.scratch, ...granted.allow, ...state],
    allow_file: [...c.writableFiles, ...expanded(access.writeFiles)],
    read: [...c.lockedPaths, ...granted.read, ...expanded(access.read), ...host.read],
    read_file: [...host.readFiles],
    bypass_protection: keychain,
  };
  if ([...Object.values(filesystem).flat(), ...c.writablePaths].some(hasControlCharacter)) {
    throw new SandboxRefusal(
      "a folder the sandbox needs has a control character in its name; rename it",
    );
  }
  return {
    meta: { name: "livespec-session", version: "1" },
    extends: "default",
    groups: { exclude: COMMAND_BLOCKLISTS },
    filesystem,
    ...(i.platform === "darwin"
      ? {
          unsafe_macos_seatbelt_rules: macosRules(c.writablePaths, [
            c.scratch,
            ...c.writablePaths,
            ...state,
          ]),
        }
      : {}),
  };
}
