import { domainError, err, idOf, ok } from "@livespec/contracts";
import type {
  ScoutAgentPorts,
  ScoutFindingArg,
  ScoutSurveyStateName,
} from "../../src/scout-ports.ts";
import type { PortError, PortIssue } from "../../src/shaping-ports.ts";

export type ScoutPortName = "record" | "submit";

export type InMemoryScoutAgentPorts = ScoutAgentPorts & {
  /** Sets the survey state reported for a task; `undefined` removes the survey. */
  setState(taskId: string, state: ScoutSurveyStateName | undefined): void;
  readonly calls: {
    records: { taskId: string; items: ScoutFindingArg[] }[];
    submits: { taskId: string; summary: string; openPoints: readonly string[] }[];
  };
  refuseNext(port: ScoutPortName, error: PortError): void;
};

const blank = (s: string) => s.trim() === "";

/** Mirrors the scouts finding rule (issue paths are relative to the finding). */
function findingIssues(item: ScoutFindingArg): readonly PortIssue[] {
  const issues: PortIssue[] = [];
  const mustNotBeBlank = (path: string, value: string) => {
    if (blank(value)) issues.push({ path, message: "must not be blank" });
  };
  mustNotBeBlank("text", item.text);
  item.files.forEach((f, i) => {
    mustNotBeBlank(`files.${i}.path`, f.path);
    if (f.line !== undefined && (!Number.isInteger(f.line) || f.line < 1)) {
      issues.push({ path: `files.${i}.line`, message: "must be an integer of at least 1" });
    }
  });
  item.evidence.forEach((e, i) => {
    if (e.kind === "file") mustNotBeBlank(`evidence.${i}.path`, e.path);
    else if (e.kind === "command") {
      mustNotBeBlank(`evidence.${i}.command`, e.command);
      mustNotBeBlank(`evidence.${i}.output`, e.output);
    } else mustNotBeBlank(`evidence.${i}.url`, e.url);
  });
  return issues;
}

export function createInMemoryScoutAgentPorts(): InMemoryScoutAgentPorts {
  const states = new Map<string, ScoutSurveyStateName>();
  const stored = new Map<string, number>();
  const refusals = new Map<ScoutPortName, PortError>();
  const calls: InMemoryScoutAgentPorts["calls"] = { records: [], submits: [] };
  const refused = (port: ScoutPortName) => {
    const next = refusals.get(port);
    refusals.delete(port);
    return next;
  };
  return {
    calls,
    setState(taskId, state) {
      if (state === undefined) states.delete(taskId);
      else states.set(taskId, state);
    },
    refuseNext: (port, error) => void refusals.set(port, error),
    surveys: {
      stateOf: async (taskId) => states.get(taskId),
      async record(taskId, items) {
        const e = refused("record");
        if (e !== undefined) return err(e);
        calls.records.push({ taskId, items: [...items] });
        const recorded: number[] = [];
        const rejected: { index: number; issues: readonly PortIssue[] }[] = [];
        items.forEach((item, index) => {
          const issues = findingIssues(item);
          if (issues.length === 0) recorded.push(index);
          else rejected.push({ index, issues });
        });
        stored.set(taskId, (stored.get(taskId) ?? 0) + recorded.length);
        return ok({ recorded, rejected });
      },
      async submit(taskId, result) {
        const e = refused("submit");
        if (e !== undefined) return err(e);
        const rules: PortIssue[] = [];
        if (blank(result.summary)) rules.push({ path: "summary", message: "must not be blank" });
        result.openPoints.forEach((p, i) => {
          if (blank(p)) rules.push({ path: `openPoints.${i}`, message: "must not be blank" });
        });
        if (rules.length > 0) {
          return err(domainError("invalid-result", "the result is invalid", { issues: rules }));
        }
        calls.submits.push({ taskId, ...result });
        states.set(taskId, "submitted");
        return ok({ surveyId: idOf("session", taskId), findings: stored.get(taskId) ?? 0 });
      },
    },
  };
}
