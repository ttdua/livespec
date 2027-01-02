import { isRecord } from "@livespec/contracts";
import type { RequestErrorCode } from "@livespec/requests";
import { parseChoice, type Choice } from "./choice.ts";

/** The reasons an answer or a message is not accepted, as the user reads them. */
export const REFUSAL_COPY = {
  noChoice: "Choose an answer.",
  noOwnAnswer: "Write your answer.",
  noNotes: "This answer needs notes.",
  noChanges: "Say what should change.",
  noMessage: "Write a message first.",
  longMessage: "The message is too long.",
  stale: "The content changed since you read it. Reload to see it.",
  namesTaken: "A name was taken in the meantime. Check the new names and submit again.",
  unknownOption: "This answer is no longer offered. Reload to see the new options.",
  closed: "This request is already closed.",
  awaitingRevision: "This request waits for a revision.",
  openFindings: "Review findings are still open.",
  unmetConditions: "The spec cannot be approved as it is. Request changes to have it fixed.",
  noAsker: "No agent can revise this request.",
  notSent: "Your answer was not sent. Try again.",
  messageNotSent: "Your message was not sent. Try again.",
  unmetPlan: "The plan cannot be approved as it is. Request changes to have it fixed.",
  runsGoing: "The checks on the base are still running. Try again when they have ended.",
} as const;

/** What an approval of a Plan gate that fails with these issue codes is told. */
export const planRefusalText = (codes: readonly unknown[]): string =>
  codes.length > 0 && codes.every((code) => code === "base-run-pending")
    ? REFUSAL_COPY.runsGoing
    : REFUSAL_COPY.unmetPlan;

/** The fields of the answer form a refusal can belong to. */
export type AnswerField = "choice" | "ownAnswer" | "notes" | "contentVersion";

/** The form field a refusal belongs to; `undefined` for the form as a whole. */
type AnswerRefusal = Readonly<{
  path: AnswerField | undefined;
  message: string;
}>;

const FORM_REFUSALS: Readonly<Partial<Record<RequestErrorCode, string>>> = {
  "request-closed": REFUSAL_COPY.closed,
  "awaiting-revision": REFUSAL_COPY.awaitingRevision,
  "open-findings": REFUSAL_COPY.openFindings,
  "gate-conditions-unmet": REFUSAL_COPY.unmetConditions,
  "no-asker": REFUSAL_COPY.noAsker,
};

function invalidAnswer(choice: Choice): AnswerRefusal {
  if (choice.kind === "own") return { path: "ownAnswer", message: REFUSAL_COPY.noOwnAnswer };
  const message = choice.kind === "changes" ? REFUSAL_COPY.noChanges : REFUSAL_COPY.noNotes;
  return { path: "notes", message };
}

type Refused = Readonly<{
  code: RequestErrorCode;
  message: string;
  details?: Readonly<Record<string, unknown>>;
}>;

/** The codes of the plan issues a refused approval names. */
function issueCodes(details: Readonly<Record<string, unknown>>): readonly unknown[] {
  const inner = details["details"];
  const issues: unknown = isRecord(inner) ? inner["issues"] : undefined;
  return Array.isArray(issues)
    ? issues.map((issue: unknown) => (isRecord(issue) ? issue["code"] : undefined))
    : [];
}

/** How the dialog shows the service's refusal of an answer with `choice`. */
export function answerRefusal(error: Refused, choice: Choice): AnswerRefusal {
  if (error.code === "stale" && error.details?.["reason"] === "names") {
    return { path: undefined, message: REFUSAL_COPY.namesTaken };
  }
  if (error.code === "stale") return { path: "contentVersion", message: REFUSAL_COPY.stale };
  if (error.code === "unknown-option") {
    return { path: "choice", message: REFUSAL_COPY.unknownOption };
  }
  if (error.code === "invalid-answer") {
    return error.details?.["reason"] === "proposal"
      ? { path: undefined, message: REFUSAL_COPY.notSent }
      : invalidAnswer(choice);
  }
  if (error.code === "gate-conditions-unmet" && error.details?.["kind"] === "plan-gate") {
    return { path: undefined, message: planRefusalText(issueCodes(error.details)) };
  }
  const message =
    error.code === "shaping-refused"
      ? error.message
      : (FORM_REFUSALS[error.code] ?? REFUSAL_COPY.notSent);
  return { path: undefined, message };
}

/** Where the focus goes after a refusal: the first refused field, else the message below the form. */
export function refusalTarget(
  refusal: Readonly<Record<AnswerField, readonly string[]> & { error: string | undefined }>,
): Exclude<AnswerField, "contentVersion"> | "message" | undefined {
  const field = (["choice", "ownAnswer", "notes"] as const).find((f) => refusal[f].length > 0);
  if (field !== undefined) return field;
  const message = refusal.contentVersion.length > 0 || refusal.error !== undefined;
  return message ? "message" : undefined;
}

/** `answerRefusal` for the submitted text of a choice, which may be missing or malformed. */
export function submittedAnswerRefusal(error: Refused, rawChoice: string): AnswerRefusal {
  const choice = parseChoice(rawChoice);
  return choice === undefined
    ? { path: "choice", message: REFUSAL_COPY.noChoice }
    : answerRefusal(error, choice);
}

/** How the dialog shows the service's refusal of a discussion message. */
export function messageRefusal(
  code: RequestErrorCode,
): Readonly<{ path: "text" | undefined; message: string }> {
  if (code === "invalid-answer") return { path: "text", message: REFUSAL_COPY.noMessage };
  const message = code === "request-closed" ? REFUSAL_COPY.closed : REFUSAL_COPY.messageNotSent;
  return { path: undefined, message };
}
