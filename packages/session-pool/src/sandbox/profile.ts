import { join } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";
import type { SandboxAccess } from "../domain/sandbox-access.ts";
import { expandHome } from "./existing-paths.ts";
import type { HostPaths } from "./host-paths.ts";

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
const unlinkRule = (folders: readonly string[]) =>
  `(deny file-write-unlink ${folders.map((f) => `(literal ${ruleString(f)})`).join(" ")})`;

/**
 * The profile that confines one agent process: everything `confinement`, `access` and `host` name,
 * with `~/` expanded to `home`. Pure. Throws for a path holding a control character.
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
  const openedFolders = [c.scratch, ...c.writablePaths, ...expanded(access.write), ...keychain];
  const filesystem = {
    allow: openedFolders,
    allow_file: [...c.writableFiles, ...expanded(access.writeFiles)],
    read: [...c.lockedPaths, ...expanded(access.read), ...host.read],
    read_file: [...host.readFiles],
    bypass_protection: keychain,
  };
  if (Object.values(filesystem).flat().some(hasControlCharacter)) {
    throw new Error("a sandbox path holds a control character");
  }
  return {
    meta: { name: "livespec-session", version: "1" },
    extends: "default",
    groups: { exclude: COMMAND_BLOCKLISTS },
    filesystem,
    ...(i.platform === "darwin"
      ? { unsafe_macos_seatbelt_rules: [RUN_PS_UNSANDBOXED, unlinkRule(openedFolders)] }
      : {}),
  };
}
