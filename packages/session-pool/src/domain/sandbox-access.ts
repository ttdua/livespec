/**
 * What an agent itself needs inside the sandbox, besides the project's folders. Paths may start
 * with `~/` for the home folder.
 */
export type SandboxAccess = {
  /** Folders the agent writes. */
  readonly write: readonly string[];
  /** Files the agent writes. */
  readonly writeFiles: readonly string[];
  /** Folders and files the agent only reads. */
  readonly read: readonly string[];
  /** Whether the agent reaches the macOS keychain. */
  readonly keychain: boolean;
};

export const NO_SANDBOX_ACCESS: SandboxAccess = {
  write: [],
  writeFiles: [],
  read: [],
  keychain: false,
};
