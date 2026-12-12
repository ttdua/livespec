## 1. Package scaffold, version and validation

Blocked by: none

- [x] 1.1 Create `packages/prompts` from `packages/sample` as `@livespec/prompts` with dependencies `@livespec/contracts`, `@livespec/packs`, `@livespec/skills` (workspace) and run `bun install`
- [x] 1.2 Add `PROMPT_SET_VERSION` and the version marker helpers
- [x] 1.3 Add the `invalid-prompt-request` error builder collecting dotted-path issues, the shared input checks (leading `/`, `owner/repo`, single line) and the `LABELS` constant
- [x] 1.4 Add data block rendering with label validation and closing-tag escaping in any case and spacing (Untrusted data blocks)

## 2. Core livespec skills

Blocked by: 1

- [x] 2.1 Write the seven core skills (`livespec-routing`, `-shaping`, `-working`, `-scouting`, `-implementing`, `-reviewing`, `-verifying`) as embedded `SKILL.md` texts exported as skill files
- [x] 2.2 Add `coreSkillName(role)` and the test that every core skill passes `parseSkill` with its own name and that roles do not share one
- [x] 2.3 Cover the required content of `livespec-working` (turn loop, requests, `next_phase` and `phase-incomplete`, `return_to_phase`, `stuck-raised` and `stuckRequestId`) and `livespec-routing` (four decisions, no attach without explicit reference, one Shaping per message)

## 3. Role prompts

Blocked by: 1, 2

- [ ] 3.1 Write the shared protocol, the commit rule and the livespec-over-pack rule texts
- [ ] 3.2 Write the role sections for every role and the four reviewer personas
- [ ] 3.3 Add `renderRolePrompt` with persona validation and the core skill pointer
- [ ] 3.4 Test stable prefix, every role, no session detail, protocol everywhere, commit rule placement and pack neutrality

## 4. Phase entry and task packet

Blocked by: 1

- [ ] 4.1 Write "What this phase asks" and "Outputs in livespec" per phase kind
- [ ] 4.2 Add `renderPhaseEntry` (facts, return section, phase texts, pack notes by role, skills as `owner/repo:skill — path`)
- [ ] 4.3 Add `renderTaskPacket` (optional phase section without the phase texts, then the task fields)
- [ ] 4.4 Test first entry, return repeating skills, missing notes, same text across packs, only-task-varies, packet without phase and the reported issues

## 5. Pack notes for the bundled pack

Blocked by: 4

- [ ] 5.1 Add `fragments` keyed by role to `packages/packs/bundled/agent-skills/manifest.yaml` (`main` in every phase; `reviewer` in `build` and `review`)
- [ ] 5.2 Regenerate `packages/packs/src/bundled/bundled-files.ts` with `bun packages/packs/scripts/gen-bundled-packs.ts` and run the whole test suite
- [ ] 5.3 Test that the bundled `define` phase entry for `main` shows the note naming `spec-driven-development` and that the fragment keys are exactly as specified

## 6. Fingerprint and gate

Blocked by: 2, 3, 4

- [ ] 6.1 Add the fingerprint test over every shipped text and the renderer outputs for a fixed input set, with the recorded hash for version 1
- [ ] 6.2 Export the public API from `packages/prompts/src/index.ts` and run `bun run check`
