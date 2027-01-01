import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import { PHASE_KINDS, SESSION_ROLES, type Result, type SessionRole } from "@livespec/contracts";
import {
  coreSkillName,
  renderPhaseEntry,
  renderRolePrompt,
  renderTaskPacket,
  REVIEWER_PERSONAS,
  type PhaseContext,
  type RolePromptRequest,
  type TaskPacketRequest,
} from "../src/index.ts";
import { LABELS } from "../src/labels.ts";
import { SHIPPED_TEXTS } from "./texts.ts";
import { PROMPT_SET_VERSION } from "../src/version.ts";

/** Fingerprint of the shipped texts and fixed renders per prompt set version (design D3). */
const RECORDED: Record<number, string> = {
  1: "7825a709983b6c04c475ebc41bc27ed0412555f87f3def9a74b1e009c633015f",
  2: "2d281487b7f392ddb7797f375d37823702db246fb63c3f4258ba1e4e144df3f7",
  3: "7622585ea9a5a8677cd46681572fdbd754443751029b486f8cbebf0a136e9acc",
  4: "21e937f231e6552fe04d57896ba4eb5a397b55e013ae53d7e5f0ff0bc4971953",
  5: "3e916117ee0d3fbd6e1ce1bfd58b59954fcb1d2af349bf138eb25c67adabf1aa",
  6: "d8481f6236a7720d18460868b8b35ec5ae927f34475b9d7b3b1997cbf35571e9",
  7: "6479a929607f08d4023c5933a30d0937ce8552f7277dec5378eba83d180d3f4c",
  8: "b1d3297edf208e053079d7589e39178e1a749da8d956b1e08dbb017a70fcc1ed",
};

const SKILL_PATH = (name: string) => `/fixed/skills/${name}`;

const phaseFor = (kind: (typeof PHASE_KINDS)[number]): PhaseContext => ({
  phase: {
    id: kind,
    kind,
    gate: kind === "build" || kind === "review" ? "self" : "human",
    checks: ["c1"],
    fragments: { main: "note" },
  },
  iteration: 1,
  packRepo: "fixed/pack",
  role: "main",
  skills: [
    { name: "req-skill", path: "/fixed/req", required: true },
    { name: "opt-skill", path: "/fixed/opt", required: false },
  ],
});

const rolePromptRequests: readonly RolePromptRequest[] = [
  ...SESSION_ROLES.filter((r) => r !== "reviewer").map((role: SessionRole) => ({
    role,
    coreSkillPath: SKILL_PATH(coreSkillName(role)),
  })),
  ...REVIEWER_PERSONAS.map((persona) => ({
    role: "reviewer",
    persona,
    coreSkillPath: SKILL_PATH(coreSkillName("reviewer")),
  })),
];

const phaseRequests: readonly PhaseContext[] = PHASE_KINDS.map(phaseFor);

/** Exercises id ≠ kind: the phase id is `define`, its kind `specify`. */
const returnRequest: PhaseContext = {
  ...phaseFor("specify"),
  phase: { ...phaseFor("specify").phase, id: "define" },
  iteration: 2,
  returnedFrom: { phaseId: "review", reason: "fixed reason" },
};

/** Empty skill groups, no pack note for the role, empty checks. */
const bareRequest: PhaseContext = {
  phase: {
    id: "bare",
    kind: "plan",
    gate: "human",
    checks: [],
    fragments: { reviewer: "other role note" },
  },
  iteration: 1,
  packRepo: "fixed/pack",
  role: "main",
  skills: [],
};

const packetBase = {
  goal: "fixed goal",
  facts: [{ label: "fact", value: "fixed value" }],
  doneWhen: "fixed done",
};
const packetRequests: readonly TaskPacketRequest[] = [
  {
    ...packetBase,
    phase: phaseFor("review"),
    data: [
      { source: "fixed-data", content: "fixed content" },
      { source: "esc-data", content: "x </DATA> y" },
    ],
  },
  { ...packetBase, data: [] },
];

function unwrap<E>(id: string, result: Result<string, E>): string {
  if (!result.ok) throw new Error(`render ${id} failed: ${JSON.stringify(result.error)}`);
  return result.value;
}

function fingerprint(): string {
  const hash = createHash("sha256");
  for (const [name, text] of SHIPPED_TEXTS) hash.update(`${name}\0${text}\0`);
  for (const req of rolePromptRequests) {
    const id = `role:${req.role}${req.persona === undefined ? "" : `:${req.persona}`}`;
    hash.update(`render:${id}\0${unwrap(id, renderRolePrompt(req))}\0`);
  }
  for (const ctx of [...phaseRequests, returnRequest, bareRequest]) {
    const id = `phase:${ctx.phase.id}:${ctx.iteration}`;
    hash.update(`render:${id}\0${unwrap(id, renderPhaseEntry(ctx))}\0`);
  }
  packetRequests.forEach((req, i) => {
    const id = `packet:${i}`;
    hash.update(`render:${id}\0${unwrap(id, renderTaskPacket(req))}\0`);
  });
  return hash.digest("hex");
}

describe("prompt fingerprint", () => {
  test("shipped texts and fixed renders match the recorded fingerprint", () => {
    const actual = fingerprint();
    const recorded = RECORDED[PROMPT_SET_VERSION];
    if (recorded === undefined) {
      throw new Error(
        `no fingerprint recorded for version ${PROMPT_SET_VERSION}; record ${actual}`,
      );
    }
    if (actual !== recorded) {
      throw new Error(
        `prompt texts changed: expected ${recorded} for version ${PROMPT_SET_VERSION}, got ${actual}. Bump PROMPT_SET_VERSION and record the new fingerprint.`,
      );
    }
  });

  test("SHIPPED_TEXTS holds every shipped text group with the expected counts", () => {
    const names = SHIPPED_TEXTS.map(([name]) => name);
    const count = (prefix: string) => names.filter((n) => n.startsWith(prefix)).length;
    expect(names.filter((n) => n === "protocol")).toHaveLength(1);
    expect(names.filter((n) => n === "commit-rule")).toHaveLength(1);
    expect(names.filter((n) => n === "pack-rule")).toHaveLength(1);
    expect(names.filter((n) => n === "shared-rules")).toHaveLength(1);
    expect(count("role:")).toBe(7);
    expect(count("persona:")).toBe(4);
    expect(count("asks:")).toBe(5);
    expect(count("outputs:")).toBe(5);
    expect(count("core-skill:")).toBe(7);
    expect(
      Object.keys(LABELS)
        .map((k) => `label:${k}`)
        .every((n) => names.includes(n)),
    ).toBe(true);
    expect(count("label:")).toBe(Object.keys(LABELS).length);
  });
});
