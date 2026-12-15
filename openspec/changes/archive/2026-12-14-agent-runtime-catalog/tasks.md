## 1. Launch values and known runtimes catalog

Blocked by: none

- [x] 1.1 Extend the profile value tests in `packages/session-pool/src/domain/profiles.test.ts` with each profile's launch value (`pi`, `opencode`, `claude`; none for `default`) and watch them fail
- [x] 1.2 Add `launch?` to `AgentProfile` and the launch values to `PI`, `OPENCODE`, `CLAUDE` in `packages/session-pool/src/domain/profiles.ts`
- [x] 1.3 Write failing tests in `packages/session-pool/src/domain/runtimes.test.ts`: *A launchable profile joins the catalog* (fake profile list through `runtimesFrom`), *Default runtimes are listed* and *Each runtime selects its own profile* (through `knownRuntimes()` and `profileFor`)
- [x] 1.4 Implement `runtimesFrom` and `KnownRuntime` in `packages/session-pool/src/domain/runtimes.ts`, and `knownRuntimes()` over the selection table order in `profiles.ts`; export through the package root
- [x] 1.5 Run `bun run check` and confirm it passes
