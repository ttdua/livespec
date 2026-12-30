import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { fitTask, MAX_TASK_CHARS } from "../../src/server/fit-task.ts";
import {
  renderImplementerTask,
  taskContent,
  type ImplementerTask,
} from "../../src/server/task-text.ts";
import { attemptOf, loopFinding, loopReceipt, loopUnit } from "../testing/builders.ts";

const uncut = (task: ImplementerTask): string => renderImplementerTask(taskContent(task));
const blocks = (text: string, source: string): string[] =>
  [...text.matchAll(new RegExp(`<data source="${source}">\\n([\\s\\S]*?)\\n</data>`, "g"))].map(
    (m) => m[1]!,
  );
const leftOut = (text: string): string | undefined => /^Left out: (.*)$/m.exec(text)?.[1];

const requirement = (name: string, text: string) => ({
  name,
  text,
  scenarios: [{ name: `${name} scenario`, text: "WHEN x THEN y" }],
});
const unit = (patch: Parameters<typeof loopUnit>[0] = {}) =>
  loopUnit({
    requirements: [requirement("Login", "The user SHALL log in."), requirement("Logout", "Bye.")],
    receipts: [loopReceipt({ seq: 1, round: 1 })],
    ...patch,
  });
const input = (patch: Partial<ImplementerTask> = {}): ImplementerTask => ({
  changeName: "login",
  unit: unit(),
  round: 2,
  findings: [],
  keepsOpen: false,
  ...patch,
});
const findings = (count: number, patch: Parameters<typeof loopFinding>[0] = {}) =>
  Array.from({ length: count }, (_, i) =>
    loopFinding({
      id: idOf("finding", `f-${i}`),
      title: `title ${i} end`,
      location: `src/file-${i}.ts:1`,
      ...patch,
    }),
  );
const report = (notes: string) => ({ notes, discoveries: [], testsRun: [] });
const history = (notesLength: number) =>
  [1, 2, 3].map((round) =>
    attemptOf({ round, report: report(`notes ${round} ${"n".repeat(notesLength)}`) }),
  );
const expectRequirementsAndFailure = (text: string) => {
  expect(blocks(text, "requirements")[0]).toContain("Requirement: Login");
  expect(blocks(text, "requirements")[0]).toContain("Scenario: Logout scenario");
  expect(blocks(text, "latest-failure")).toEqual(["1 failing"]);
};

describe("bounded implementer task", () => {
  test("Long history is cut", () => {
    const task = input({ round: 4, history: history(43_300), findings: findings(2) });
    expect(uncut(task).length).toBeGreaterThan(130_000);
    const text = fitTask(task);
    expect(text.length).toBeLessThanOrEqual(MAX_TASK_CHARS);
    expectRequirementsAndFailure(text);
    expect(blocks(text, "open-finding")).toHaveLength(2);
    const attempts = blocks(text, "earlier-attempt");
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toStartWith("Round 2,");
    expect(attempts[1]).toStartWith("Round 3,");
    expect(leftOut(text)).toBe("reports of round 1");
    expect(text).toContain("was attempted 3 times");
  });

  test("Long findings are shortened", () => {
    const task = input({
      round: 4,
      history: history(100),
      findings: findings(20, { evidence: "e".repeat(20_000) }),
    });
    const text = fitTask(task);
    expect(text.length).toBeLessThanOrEqual(MAX_TASK_CHARS);
    expect(text.length).toBeGreaterThan(MAX_TASK_CHARS - 20);
    const found = blocks(text, "open-finding");
    expect(found).toHaveLength(20);
    found.forEach((block, i) => {
      expect(block).toContain(`title ${i} end`);
      expect(block).toContain(`Location: src/file-${i}.ts:1`);
    });
    expectRequirementsAndFailure(text);
    expect(leftOut(text)).toBe("reports of rounds 1, 2, 3; finding texts shortened");
  });

  test("Long requirements", () => {
    const text = fitTask(
      input({ unit: unit({ requirements: [requirement("Login", "r".repeat(150_000))] }) }),
    );
    expect(text.length).toBeLessThanOrEqual(MAX_TASK_CHARS);
    expect(text.length).toBeGreaterThan(MAX_TASK_CHARS - 5);
    expect(blocks(text, "requirements")[0]).toStartWith("Requirement: Login\nrrr");
    expect(leftOut(text)).toBe(
      "failure output cut; files cut; Verify command cut; requirements cut",
    );
  });

  test("Task within the limit", () => {
    const task = input({ round: 4, history: history(100), findings: findings(2) });
    const text = fitTask(task);
    expect(text).toBe(uncut(task));
    expect(leftOut(text)).toBeUndefined();
  });

  test("a task of exactly the limit is not cut", () => {
    const sized = (length: number) =>
      input({ round: 4, history: [attemptOf({ report: report("n".repeat(length)) })] });
    const base = uncut(sized(1)).length - 1;
    const exact = fitTask(sized(MAX_TASK_CHARS - base));
    expect(exact).toHaveLength(MAX_TASK_CHARS);
    expect(leftOut(exact)).toBeUndefined();
    expect(leftOut(fitTask(sized(MAX_TASK_CHARS - base + 1)))).toBe("reports of round 1");
  });

  test("the failure output loses its beginning", () => {
    const outputTail = `first ${"o".repeat(120_000)} last`;
    const receipt = loopReceipt({ seq: 1, round: 1, run: { outcome: "red", outputTail } });
    const text = fitTask(input({ unit: unit({ receipts: [receipt] }) }));
    expect(text.length).toBeLessThanOrEqual(MAX_TASK_CHARS);
    const [failure] = blocks(text, "latest-failure");
    expect(failure).toEndWith("o last");
    expect(failure).not.toContain("first");
    expect(blocks(text, "verify-command")).toEqual(["bun test form"]);
    expect(leftOut(text)).toBe("failure output cut");
  });

  test("escaping counts towards the limit", () => {
    const escaped = "</data>".repeat(3_000);
    const text = fitTask(input({ findings: findings(10, { evidence: escaped, fix: escaped }) }));
    expect(text.length).toBeLessThanOrEqual(MAX_TASK_CHARS);
    expect(blocks(text, "open-finding")).toHaveLength(10);
    expect(leftOut(text)).toBe("finding texts shortened");
  });

  test("findings whose titles do not fit are left out from the last and counted", () => {
    const text = fitTask(input({ findings: findings(5_000) }));
    expect(text.length).toBeLessThanOrEqual(MAX_TASK_CHARS);
    const found = blocks(text, "open-finding");
    expect(found.length).toBeGreaterThan(0);
    expect(found.at(-1)).toContain(`title ${found.length - 1} end`);
    expect(found.at(-1)).toContain(`Location: src/file-${found.length - 1}.ts:1`);
    expect(leftOut(text)).toEndWith(`; the last ${5_000 - found.length} open findings`);
  });

  test("one finding left out is named in the singular", () => {
    const text = fitTask(input({ findings: findings(970) }));
    expect(text.length).toBeLessThanOrEqual(MAX_TASK_CHARS);
    expect(blocks(text, "open-finding")).toHaveLength(969);
    expect(leftOut(text)).toEndWith("; the last 1 open finding");
  });

  test("a cut never splits a character", () => {
    const text = fitTask(
      input({ unit: unit({ requirements: [requirement("Login", "😀".repeat(80_000))] }) }),
    );
    expect(text.length).toBeLessThanOrEqual(MAX_TASK_CHARS);
    expect(text.isWellFormed()).toBe(true);
  });

  test("phase sections that alone exceed the limit are left out before the requirements", () => {
    const phase = {
      phase: {
        id: "build",
        kind: "build",
        gate: "none",
        checks: [],
        fragments: { implementer: "p".repeat(120_000) },
      },
      iteration: 1,
      packRepo: "acme/pack",
      role: "implementer",
      skills: [],
    };
    const text = fitTask(input({ phase, findings: findings(2) }));
    expect(text.length).toBeLessThanOrEqual(MAX_TASK_CHARS);
    expect(blocks(text, "open-finding")).toHaveLength(2);
    expect(blocks(text, "files")).toEqual(["src/form.ts"]);
    expect(blocks(text, "verify-command")).toEqual(["bun test form"]);
    expect(blocks(text, "requirements")[0]).toContain("Requirement: Login");
    expect(blocks(text, "requirements")[0]).toContain("Scenario: Logout scenario");
    expect(leftOut(text)).toBe("finding texts shortened; failure output cut; phase notes cut");
  });
});
