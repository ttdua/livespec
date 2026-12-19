import { err, ok, type Result } from "@livespec/contracts";
import type {
  FindingEvidence,
  FindingFile,
  FindingIssue,
  ScoutFindingInput,
  ScoutResult,
} from "./survey.ts";

export const MAX_TEXT = 2000;
export const MAX_LIST = 20;
export const MAX_PATH_TEXT = 500;
export const MAX_SUMMARY = 4000;
export const MAX_OPEN_POINT = 500;

type Obj = Readonly<Record<string, unknown>>;
type Issues = { readonly issues: readonly FindingIssue[] };

const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);

/** A non-blank string within `max`, else an issue at `path`. */
function text(out: FindingIssue[], path: string, x: unknown, max: number): string {
  if (typeof x !== "string" || x.trim() === "") {
    out.push({ path, message: "must be a non-blank string" });
    return "";
  }
  if (x.length > max) out.push({ path, message: `must be at most ${max} characters` });
  return x;
}

function line(out: FindingIssue[], path: string, x: unknown): number {
  if (typeof x === "number" && Number.isInteger(x) && x >= 1) return x;
  out.push({ path, message: "must be an integer of at least 1" });
  return 1;
}

function items(out: FindingIssue[], path: string, x: unknown): readonly unknown[] {
  if (Array.isArray(x) && x.length >= 1 && x.length <= MAX_LIST) return x;
  out.push({ path, message: `must hold 1 to ${MAX_LIST} items` });
  return [];
}

function file(out: FindingIssue[], at: string, x: unknown): FindingFile {
  if (!isObj(x)) {
    out.push({ path: at, message: "must be an object" });
    return { path: "" };
  }
  const path = text(out, `${at}.path`, x["path"], MAX_PATH_TEXT);
  return x["line"] === undefined ? { path } : { path, line: line(out, `${at}.line`, x["line"]) };
}

function evidence(out: FindingIssue[], at: string, x: unknown): FindingEvidence {
  const bad: FindingEvidence = { kind: "link", url: "" };
  if (!isObj(x)) {
    out.push({ path: at, message: "must be an object" });
    return bad;
  }
  switch (x["kind"]) {
    case "file":
      return {
        kind: "file",
        path: text(out, `${at}.path`, x["path"], MAX_PATH_TEXT),
        line: line(out, `${at}.line`, x["line"]),
      };
    case "command":
      return {
        kind: "command",
        command: text(out, `${at}.command`, x["command"], MAX_TEXT),
        output: text(out, `${at}.output`, x["output"], MAX_TEXT),
      };
    case "link":
      return { kind: "link", url: text(out, `${at}.url`, x["url"], MAX_PATH_TEXT) };
    default:
      out.push({ path: `${at}.kind`, message: "must be file, command or link" });
      return bad;
  }
}

/** The finding as given, or its issues at dotted paths relative to the finding. */
export function parseFinding(raw: unknown): Result<ScoutFindingInput, Issues> {
  if (!isObj(raw)) return err({ issues: [{ path: "", message: "must be an object" }] });
  const out: FindingIssue[] = [];
  const finding: ScoutFindingInput = {
    text: text(out, "text", raw["text"], MAX_TEXT),
    files: items(out, "files", raw["files"]).map((f, i) => file(out, `files.${i}`, f)),
    evidence: items(out, "evidence", raw["evidence"]).map((e, i) =>
      evidence(out, `evidence.${i}`, e),
    ),
  };
  return out.length > 0 ? err({ issues: out }) : ok(finding);
}

/** Issues of one scout finding; empty when it is valid. */
export function checkFinding(raw: unknown): readonly FindingIssue[] {
  const r = parseFinding(raw);
  return r.ok ? [] : r.error.issues;
}

/** The scout result, or its issues. Text is kept as given. */
export function checkResult(raw: unknown): Result<ScoutResult, Issues> {
  if (!isObj(raw)) return err({ issues: [{ path: "", message: "must be an object" }] });
  const out: FindingIssue[] = [];
  const summary = text(out, "summary", raw["summary"], MAX_SUMMARY);
  const given = raw["openPoints"];
  let openPoints: string[] = [];
  if (!Array.isArray(given) || given.length > MAX_LIST) {
    out.push({ path: "openPoints", message: `must be an array of at most ${MAX_LIST} items` });
  } else {
    openPoints = given.map((p, i) => {
      const at = `openPoints.${i}`;
      const point = text(out, at, p, MAX_OPEN_POINT);
      if (/[\r\n]/.test(point)) out.push({ path: at, message: "must be one line" });
      return point;
    });
  }
  return out.length > 0 ? err({ issues: out }) : ok({ summary, openPoints });
}
