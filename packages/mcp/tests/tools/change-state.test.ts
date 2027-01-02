import { describe, expect, test } from "bun:test";
import { domainError, idOf, PHASE_KINDS } from "@livespec/contracts";
import type { SessionBinding } from "../../src/domain/binding.ts";
import {
  MAIN_AGENT_TOOLS,
  type ChangeToolState,
  type MainAgentTool,
} from "../../src/domain/change-tools.ts";
import { mainBinding, running, setup, SH, VALID_ARGS } from "./main-agent-setup.ts";

const KINDS_OF: Partial<Record<MainAgentTool, readonly string[]>> = {
  write_change_document: ["specify"],
  edit_spec_delta: ["specify"],
  write_plan: ["plan"],
  request_gate: ["specify", "plan"],
};

describe("Change state check", () => {
  test("Every main agent tool refused on a closed change", async () => {
    const s = setup({ stage: "closed" });
    for (const name of MAIN_AGENT_TOOLS) {
      expect({ name, r: await s.call(name, VALID_ARGS[name]) }).toEqual({
        name,
        r: { outcome: "refused", message: "the change is closed" },
      });
    }
    expect(s.writes()).toBe(0);
  });

  test("Main session bound to a Shaping", async () => {
    const s = setup();
    const binding = { ...mainBinding, subject: { kind: "shaping", id: SH } } as const;
    expect(await s.call("report_progress", VALID_ARGS.report_progress, binding)).toEqual({
      outcome: "refused",
      message: "this session is not bound to a change",
    });
    expect(s.writes()).toBe(0);
  });

  test("an unknown change is refused", async () => {
    const s = setup();
    const binding: SessionBinding = {
      ...mainBinding,
      subject: { kind: "change", id: idOf("change", "c9") },
    };
    expect(await s.call("report_progress", VALID_ARGS.report_progress, binding)).toEqual({
      outcome: "refused",
      message: "the change was not found",
    });
  });

  test("Change closed after the check", async () => {
    const s = setup();
    s.ports.refuseNext("delta", domainError("change-closed", "the change is closed"));
    expect(await s.call("edit_spec_delta", VALID_ARGS.edit_spec_delta)).toEqual({
      outcome: "failed",
      code: "change-closed",
      message: "the change is closed",
    });
  });
});

describe("States that allow a main agent tool", () => {
  async function refusals(state: ChangeToolState) {
    const s = setup(state);
    const refused: Partial<Record<MainAgentTool, string>> = {};
    for (const name of MAIN_AGENT_TOOLS) {
      const r = await s.call(name, VALID_ARGS[name]);
      if (r.outcome === "refused") refused[name] = r.message;
      else expect({ name, outcome: r.outcome }).toEqual({ name, outcome: "ok" });
    }
    return { refused, writes: s.writes() };
  }

  test("Paused change", async () => {
    const paused = "the change is paused";
    expect(await refusals(running({ paused: true }))).toEqual({
      refused: {
        write_change_document: paused,
        edit_spec_delta: paused,
        write_plan: "the change is paused",
        request_gate: paused,
        next_phase: paused,
        return_to_phase: paused,
        ask_question: paused,
      },
      writes: 4,
    });
  });

  const planOnly = { write_plan: "write_plan is not allowed in a specify phase" };

  test("Phase without a gate", async () => {
    const phase = { id: "define", kind: "specify", iteration: 1, gate: "self" } as const;
    expect(await refusals(running({ phase }))).toEqual({
      refused: { ...planOnly, request_gate: "this phase has no gate" },
      writes: 9,
    });
  });

  test("Approved gate freezes the drafts", async () => {
    const approved = "the gate of this iteration is approved";
    expect(await refusals(running({ gateApproved: true }))).toEqual({
      refused: {
        ...planOnly,
        write_change_document: approved,
        edit_spec_delta: approved,
        request_gate: approved,
      },
      writes: 7,
    });
  });

  test("Approved Plan gate closes the plan", async () => {
    const phase = { id: "plan", kind: "plan", iteration: 1, gate: "escalating" } as const;
    const s = setup(running({ phase, gateApproved: true }));
    const approved = {
      outcome: "refused",
      message: "the gate of this iteration is approved",
    } as const;
    expect(await s.call("write_plan", VALID_ARGS.write_plan)).toEqual(approved);
    expect(await s.call("request_gate", VALID_ARGS.request_gate)).toEqual(approved);
    expect((await s.call("next_phase", VALID_ARGS.next_phase)).outcome).toBe("ok");
    expect(s.ports.calls.moves).toHaveLength(1);
  });

  test("Every phase kind", async () => {
    for (const kind of PHASE_KINDS) {
      const state: ChangeToolState = running({
        phase: { id: kind, kind, iteration: 1, gate: "human" },
      });
      const s = setup(state);
      for (const name of MAIN_AGENT_TOOLS) {
        const r = await s.call(name, VALID_ARGS[name]);
        const refused = KINDS_OF[name]?.includes(kind) === false;
        expect({ kind, name, r }).toMatchObject({
          r: refused
            ? { outcome: "refused", message: `${name} is not allowed in a ${kind} phase` }
            : { outcome: "ok" },
        });
      }
    }
  });
});
