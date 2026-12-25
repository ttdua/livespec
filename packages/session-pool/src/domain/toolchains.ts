/** The download caches a toolchain writes while it builds; paths start with `~/`. */
export type ToolchainCaches = {
  /** Folders. */
  readonly write: readonly string[];
  /** Lock files the caches need. */
  readonly writeFiles: readonly string[];
};

const SHARED = [
  "~/.cargo/registry",
  "~/.cargo/git",
  "~/go/pkg/mod",
  "~/.bun/install/cache",
  "~/.npm",
];

const CARGO_LOCKS = [
  "~/.cargo/.package-cache",
  "~/.cargo/.package-cache-mutate",
  "~/.cargo/.global-cache",
];

export const TOOLCHAIN_CACHES: Readonly<Record<"darwin" | "linux", ToolchainCaches>> = {
  darwin: {
    write: [
      ...SHARED,
      "~/Library/Caches/go-build",
      "~/Library/Caches/pip",
      "~/Library/Caches/pnpm",
      "~/Library/pnpm/store",
      "~/.cache/uv",
    ],
    writeFiles: CARGO_LOCKS,
  },
  linux: {
    write: [
      ...SHARED,
      "~/.cache/go-build",
      "~/.cache/pip",
      "~/.cache/pnpm",
      "~/.local/share/pnpm/store",
      "~/.cache/uv",
    ],
    writeFiles: CARGO_LOCKS,
  },
};

/** The folders of installed programs, which nothing that is opened for writing may reach. */
export const PROGRAM_FOLDERS: readonly string[] = [".cargo/bin", ".rustup", "go/bin", ".bun/bin"];

/** The folders and files of installed programs and toolchains, which are only read. */
export const TOOLCHAIN_READS: readonly string[] = [
  "~/.cargo/bin",
  "~/.cargo/config.toml",
  "~/.rustup",
  "~/.bun",
  "~/go/bin",
  "~/.local/share/uv",
];

export const toolchainCaches = (platform: "darwin" | "linux"): ToolchainCaches =>
  TOOLCHAIN_CACHES[platform];
