# Agent Runtime Catalog Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Agent profiles declare their default launch value, and `@livespec/session-pool` exports `knownRuntimes()` derived from them.

**Architecture:** Pure domain only. `AgentProfile` gains optional `launch` data (`domain/profiles.ts`). A pure `runtimesFrom(profiles)` in `domain/runtimes.ts` maps launchable profiles to `KnownRuntime`; `knownRuntimes()` in `profiles.ts` applies it to the profiles in selection-table order (design D2, D3). The package root already re-exports `profiles.ts`; it adds `export type { KnownRuntime }` only.

**Tech Stack:** TypeScript, Bun, `bun:test`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `AgentLaunch` | new | `{ readonly label: string; readonly command: string; readonly args: readonly string[] }` (in `profiles.ts`) | yes (root via `export *`) |
| `AgentProfile` | modified | adds `readonly launch?: AgentLaunch`; all other fields unchanged | yes |
| `KnownRuntime` | new | `{ readonly profile: ProfileName; readonly label: string; readonly command: string; readonly args: readonly string[]; readonly skillDelivery: SkillDelivery }` (in `runtimes.ts`, re-exported from root as a type) | yes |
| `knownRuntimes` | new | `() => readonly KnownRuntime[]` (in `profiles.ts`) | yes |
| `runtimesFrom` | new | `(profiles: readonly AgentProfile[]) => readonly KnownRuntime[]` (in `runtimes.ts`, not exported from root) | no |

Launch values (spec *Agent profile contents*): `pi` → `{ label: "pi (pi-acp)", command: "pi-acp", args: [] }`; `opencode` → `{ label: "opencode (opencode acp)", command: "opencode", args: ["acp"] }`; `claude` → `{ label: "Claude (claude-agent-acp)", command: "npx", args: ["-y", "@agentclientprotocol/claude-agent-acp@0.117.1"] }`; `default` → none.

---

## Task 1: Launch values and known runtimes catalog — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/session-pool/src/domain/profiles.ts`
- Modify: `packages/session-pool/src/domain/profiles.test.ts`
- Create: `packages/session-pool/src/domain/runtimes.ts`
- Create: `packages/session-pool/src/domain/runtimes.test.ts`
- Modify: `packages/session-pool/src/index.ts`

**Interfaces:** `AgentLaunch`, `AgentProfile`, `KnownRuntime`, `knownRuntimes`, `runtimesFrom` (see Contracts).

- [ ] **Step 1 (1.1): Failing profile tests.** In `profiles.test.ts`, add to `pi profile values`: `expect(pi.launch).toEqual({ label: "pi (pi-acp)", command: "pi-acp", args: [] })`; to `opencode profile values`: `expect(opencode.launch).toEqual({ label: "opencode (opencode acp)", command: "opencode", args: ["acp"] })`; to `Claude profile values`: `expect(claude.launch).toEqual({ label: "Claude (claude-agent-acp)", command: "npx", args: ["-y", "@agentclientprotocol/claude-agent-acp@0.117.1"] })`; to `default profile values`: `expect(other.launch).toBeUndefined()`.
- [ ] **Step 2:** Run `bun test packages/session-pool/src/domain/profiles.test.ts` → FAIL on the three `launch` assertions (TS type error or `undefined`).
- [ ] **Step 3 (1.2): Implement.** In `profiles.ts`, add `export type AgentLaunch` and `readonly launch?: AgentLaunch;` (doc comment: "How livespec launches this agent by default; absent when it has no default launch.") to `AgentProfile`; set the three launch values from Contracts on `PI`, `OPENCODE`, `CLAUDE`. `DEFAULT` unchanged.
- [ ] **Step 4:** Run the same test → PASS.
- [ ] **Step 5 (1.3): Failing catalog tests** in new `runtimes.test.ts` (`import { describe, expect, test } from "bun:test"`):
  - `test("A launchable profile joins the catalog")`: `def = profileFor({ command: "goose", args: [] })` (no launch, no delivery); `extra = { ...def, launch: { label: "Extra", command: "extra-acp", args: [] } }` (an additional profile; its name stays `"default"` because `ProfileName` is closed, which the test does not depend on). `runtimesFrom([pi, extra, def])` `toEqual` `[{ profile: "pi", label: "pi (pi-acp)", command: "pi-acp", args: [], skillDelivery: "flag" }, { profile: "default", label: "Extra", command: "extra-acp", args: [], skillDelivery: "flag" }]` (order, launch-only filtering, `flag` fallback).
  - `test("Default runtimes are listed")`: `knownRuntimes()` (imported from `"../index.ts"` to prove the root export) `toEqual` the three entries from Contracts with `skillDelivery` `"flag"`, `"project-dir"`, `"project-dir"`, in order `pi`, `opencode`, `claude`; and `.some((r) => r.profile === "default")` is `false`.
  - `test("Each runtime selects its own profile")`: for each entry, `profileFor({ command: r.command, args: r.args }).name` equals `r.profile`.
- [ ] **Step 6:** Run `bun test packages/session-pool/src/domain/runtimes.test.ts` → FAIL (module not found).
- [ ] **Step 7 (1.4): Implement.**
  - `runtimes.ts`: `import type { AgentProfile, ProfileName, SkillDelivery } from "./profiles.ts";` define `KnownRuntime` and `runtimesFrom`, which keeps profiles whose `launch` is defined, in input order, mapping to `{ profile: p.name, label, command, args, skillDelivery: p.skillDelivery ?? "flag" }`. Type-only import → no runtime cycle.
  - `profiles.ts`: `import { runtimesFrom, type KnownRuntime } from "./runtimes.ts";` add `const ORDERED_PROFILES: readonly AgentProfile[] = [...new Set(Object.values(PROFILES_BY_PROGRAM))];` below the table (insertion order → `pi`, `opencode`, `claude`) and `/** The agent runtimes livespec can launch by default, in profile order. */ export function knownRuntimes(): readonly KnownRuntime[] { return runtimesFrom(ORDERED_PROFILES); }`.
  - `index.ts`: add `export type { KnownRuntime } from "./domain/runtimes.ts";` (keeps `runtimesFrom` off the root).
- [ ] **Step 8:** Run `bun test packages/session-pool/src/domain` → PASS.
- [ ] **Step 9 (1.5): Gate.** Run `bun run check` → every step passes (typecheck, lint, format, test, build). Fix formatting with `bun run format` if needed.
- [ ] **Step 10: Commit** `feat(session-pool): declare launch values and list known agent runtimes`.

No user journey: the change has no user-facing scenario (the picker is #58).

---

## Scenario → test

- pi profile values → `profiles.test.ts` › `pi profile values`
- opencode profile values → `profiles.test.ts` › `opencode profile values`
- Claude profile values → `profiles.test.ts` › `Claude profile values`
- default profile values → `profiles.test.ts` › `default profile values`
- Default runtimes are listed → `runtimes.test.ts` › `Default runtimes are listed`
- Each runtime selects its own profile → `runtimes.test.ts` › `Each runtime selects its own profile`
- A launchable profile joins the catalog → `runtimes.test.ts` › `A launchable profile joins the catalog`
