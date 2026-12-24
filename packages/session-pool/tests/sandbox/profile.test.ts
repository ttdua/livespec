import { describe, expect, test } from "bun:test";
import type { SessionConfinement } from "@livespec/contracts";
import { NO_SANDBOX_ACCESS, type SandboxAccess } from "../../src/domain/sandbox-access.ts";
import { nonoProfile } from "../../src/sandbox/profile.ts";
import { SandboxRefusal } from "../../src/sandbox/refusal.ts";

const HOME = "/u/x";
const SCRATCH = "/u/x/projects/.livespec/i/s";
const TARGET = "/u/x/projects/a/target";
const KEYCHAINS = "/u/x/Library/Keychains";
const REGISTRY = "/u/x/.cargo/registry";
const CARGO_LOCK = "/u/x/.cargo/.package-cache";
const PS_RULE = '(allow process-exec (with no-sandbox) (literal "/bin/ps"))';

const CONFINEMENT: SessionConfinement = {
  lockedPaths: ["/u/x/projects", "/u/x/data"],
  scratch: SCRATCH,
  tmp: `${SCRATCH}/tmp`,
  writablePaths: [TARGET, REGISTRY],
  writableFiles: [CARGO_LOCK],
};

const ACCESS: SandboxAccess = {
  write: ["~/.claude", "/u/x/.npm"],
  writeFiles: ["~/.claude.json"],
  read: ["~/.agents"],
  keychain: false,
};

const HOST = { read: ["/u/x/.bun"], readFiles: ["/u/x/.gitconfig"] };

const profile = (
  over: {
    platform?: "darwin" | "linux";
    confinement?: SessionConfinement;
    access?: SandboxAccess;
  } = {},
) =>
  nonoProfile({
    platform: "darwin",
    home: HOME,
    confinement: CONFINEMENT,
    access: ACCESS,
    host: HOST,
    ...over,
  });

const writeRule = (...paths: string[]) =>
  `(allow file-write* ${paths.map((p) => `(subpath "${p}")`).join(" ")})`;
const unlinkRule = (...paths: string[]) =>
  `(deny file-write-unlink ${paths.map((p) => `(literal "${p}")`).join(" ")})`;

describe("nonoProfile", () => {
  test("extends the default profile without its command blocklists", () => {
    const made = profile();
    expect(made.meta).toEqual({ name: "livespec-session", version: "1" });
    expect(made.extends).toBe("default");
    expect(made.groups.exclude).toEqual([
      "dangerous_commands",
      "dangerous_commands_macos",
      "dangerous_commands_linux",
    ]);
  });

  test("sorts every path into the grant that names it", () => {
    expect(profile({ platform: "linux" }).filesystem).toEqual({
      allow: [SCRATCH, TARGET, REGISTRY, "/u/x/.claude", "/u/x/.npm"],
      allow_file: [CARGO_LOCK, "/u/x/.claude.json"],
      read: ["/u/x/projects", "/u/x/data", "/u/x/.agents", "/u/x/.bun"],
      read_file: ["/u/x/.gitconfig"],
      bypass_protection: [],
    });
  });

  test("on macOS only a rule opens the writable folders, and those not locked are read", () => {
    const { filesystem } = profile();
    expect(filesystem.allow).toEqual([SCRATCH, "/u/x/.claude", "/u/x/.npm"]);
    expect(filesystem.read).toEqual([
      "/u/x/projects",
      "/u/x/data",
      REGISTRY,
      "/u/x/.agents",
      "/u/x/.bun",
    ]);
  });

  test("opens the keychain folder on macOS when the agent needs it", () => {
    const { filesystem } = profile({ access: { ...ACCESS, keychain: true } });
    expect(filesystem.allow).toContain(KEYCHAINS);
    expect(filesystem.bypass_protection).toEqual([KEYCHAINS]);
  });

  test.each([
    ["linux", true],
    ["linux", false],
    ["darwin", false],
  ] as const)("on %s with keychain %p the keychain stays closed", (platform, keychain) => {
    const made = profile({ platform, access: { ...ACCESS, keychain } });
    expect(JSON.stringify(made)).not.toContain("Keychains");
  });

  test("lets /bin/ps out, opens the writable folders, then pins every opened folder", () => {
    expect(profile({ access: { ...ACCESS, keychain: true } }).unsafe_macos_seatbelt_rules).toEqual([
      PS_RULE,
      writeRule(TARGET, REGISTRY),
      unlinkRule(SCRATCH, TARGET, REGISTRY, "/u/x/.claude", "/u/x/.npm", KEYCHAINS),
    ]);
  });

  test("has no rule that opens folders when there are none", () => {
    const made = profile({ confinement: { ...CONFINEMENT, writablePaths: [] } });
    expect(made.unsafe_macos_seatbelt_rules).toEqual([
      PS_RULE,
      unlinkRule(SCRATCH, "/u/x/.claude", "/u/x/.npm"),
    ]);
  });

  test("has no macOS rules on Linux", () => {
    expect(profile({ platform: "linux" })).not.toHaveProperty("unsafe_macos_seatbelt_rules");
  });

  test("escapes a quote and a backslash inside a rule string", () => {
    const odd = '/u/x/projects/é "b" \\c';
    const made = profile({
      confinement: { ...CONFINEMENT, writablePaths: [odd] },
      access: NO_SANDBOX_ACCESS,
    });
    const escaped = '/u/x/projects/é \\"b\\" \\\\c';
    expect(made.unsafe_macos_seatbelt_rules?.slice(1)).toEqual([
      writeRule(escaped),
      unlinkRule(SCRATCH, escaped),
    ]);
  });

  test.each(["darwin", "linux"] as const)("refuses a control character on %s", (platform) => {
    for (const bad of ["/u/x/a\nb", "/u/x/a\u0000", "/u/x/a\u007f"]) {
      const confinement = { ...CONFINEMENT, writablePaths: [bad] };
      expect(() => profile({ platform, confinement })).toThrow(SandboxRefusal);
      expect(() => profile({ platform, confinement })).toThrow("control character");
    }
  });
});
