import { expect, test } from "bun:test";
import {
  compare,
  parseEntries,
  type Entry,
  type Finding,
} from "../../../scripts/lint/exceptions/registry.ts";

const KINDS = ["suppression"];
const FINDING: Finding = { file: "a.ts", line: 3, content: "x\ny" };
const ENTRY: Entry = {
  kind: "suppression",
  file: "a.ts",
  content: "x\ny",
  reason: "why",
  approvedBy: "ttdua",
};
const UNAPPROVED = "a.ts:3: suppression without an approved entry in lint/exceptions.json: x\ny";
const STALE = "lint/exceptions.json[0]: matches no suppression in a.ts: x\ny";

function findings(...list: readonly Finding[]): ReadonlyMap<string, readonly Finding[]> {
  return new Map([["suppression", list]]);
}

test("parseEntries accepts a complete entry", () => {
  const raw = [{ ...ENTRY }];
  expect(parseEntries(raw, KINDS)).toEqual({ entries: [ENTRY], problems: [] });
});

test("parseEntries reports a missing reason", () => {
  const { reason: _reason, ...noReason } = ENTRY;
  expect(parseEntries([noReason], KINDS).problems).toEqual([
    'lint/exceptions.json[0]: missing field "reason"',
  ]);
});

test("parseEntries reports a blank approvedBy", () => {
  expect(parseEntries([{ ...ENTRY, approvedBy: " " }], KINDS).problems).toEqual([
    'lint/exceptions.json[0]: "approvedBy" must be a non-blank string',
  ]);
});

test("parseEntries reports an unknown field", () => {
  expect(parseEntries([{ ...ENTRY, extra: 1 }], KINDS).problems).toEqual([
    'lint/exceptions.json[0]: unknown field "extra"',
  ]);
});

test("parseEntries reports a kind that is not registered", () => {
  expect(parseEntries([{ ...ENTRY, kind: "other" }], KINDS).problems).toEqual([
    'lint/exceptions.json[0]: kind "other" is not one of suppression',
  ]);
});

test("parseEntries reports a registry that is not an array", () => {
  expect(parseEntries({ ...ENTRY }, KINDS).problems).toEqual([
    "lint/exceptions.json: must be an array",
  ]);
});

test("compare: a finding with its entry is approved", () => {
  expect(compare(findings(FINDING), [ENTRY])).toEqual([]);
});

test("compare: the line number does not affect approval", () => {
  expect(compare(findings({ ...FINDING, line: 9 }), [ENTRY])).toEqual([]);
});

test("compare: a finding without an entry is reported", () => {
  expect(compare(findings(FINDING), [])).toEqual([UNAPPROVED]);
});

test("compare: an entry without a finding is stale", () => {
  expect(compare(findings(), [ENTRY])).toEqual([STALE]);
});

test("compare: changed content leaves both the finding and the entry unmatched", () => {
  expect(compare(findings({ ...FINDING, content: "x\nz" }), [ENTRY])).toEqual([
    "a.ts:3: suppression without an approved entry in lint/exceptions.json: x\nz",
    STALE,
  ]);
});

test("compare: two findings need two entries", () => {
  expect(compare(findings(FINDING, FINDING), [ENTRY])).toEqual([UNAPPROVED]);
  expect(compare(findings(FINDING, FINDING), [ENTRY, ENTRY])).toEqual([]);
});

test("compare: a refused finding is reported even with its entry", () => {
  expect(compare(findings({ ...FINDING, refusal: "why" }), [ENTRY])).toEqual([
    "a.ts:3: suppression cannot be approved (why): x\ny",
  ]);
});
