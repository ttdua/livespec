import { describe, expect, test } from "bun:test";
import { domainError, idOf, PHASE_KINDS } from "@livespec/contracts";
import type { SessionBinding } from "../../src/domain/binding.ts";
import { MAIN_AGENT_TOOLS, type ChangeToolState } from "../../src/domain/change-tools.ts";
import { mainBinding, running, setup, SH, VALID_ARGS } from "./main-agent-setup.ts";

const DRAFT_TOOLS = ["write_change_document", "edit_spec_delta", "request_gate"];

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
  test("Every phase kind", async () => {
    for (const kind of PHASE_KINDS) {
      const state: ChangeToolState = running({
        phase: { id: kind, kind, iteration: 1, gate: "human" },
      });
      const s = setup(state);
      for (const name of MAIN_AGENT_TOOLS) {
        const r = await s.call(name, VALID_ARGS[name]);
        const refused = kind !== "specify" && DRAFT_TOOLS.includes(name);
        expect({ kind, name, r }).toMatchObject({
          r: refused
            ? { outcome: "refused", message: `${name} is not allowed in a ${kind} phase` }
            : { outcome: "ok" },
        });
      }
    }
  });
});
