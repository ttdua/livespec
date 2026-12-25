import type { ShipProblem } from "./shipment.ts";

/** Whether two problems have the same step, code and message. */
export const sameProblem = (a: ShipProblem | undefined, b: ShipProblem | undefined): boolean =>
  a?.step === b?.step && a?.code === b?.code && a?.message === b?.message;

export const publishFailed = (code: string): ShipProblem => ({
  step: "publish",
  code,
  message: `the change could not be published (${code})`,
});

export const approvalOutdated: ShipProblem = {
  step: "publish",
  code: "approval-outdated",
  message:
    "the Ship gate approval does not cover the head of the change branch, a new Ship gate is needed",
};

export const mainCloneFailed = (code: string): ShipProblem => ({
  step: "main-clone",
  code,
  message: `the main clone could not be fast-forwarded (${code})`,
});

export const landingNotChecked = (code: string): ShipProblem => ({
  step: "main-clone",
  code,
  message: `the merge could not be checked against the project (${code})`,
});

const MISFITS = {
  "not-in-ship-phase": "the pull request was merged while the change was not in its ship phase",
  "base-changed": "the pull request was merged into another branch than the integration branch",
  "head-moved":
    "the merged pull request does not have the head of the change branch, a new Ship gate publishes the other commits",
  "merge-commit-missing": "the integration branch does not contain the merge commit",
} as const;

/** The clone does not know the merge commit after a fetch, so nothing can be said about the merge. */
export const mergeUnseen: ShipProblem = {
  step: "record",
  code: "merge-commit-missing",
  message:
    "the main clone does not have the merge commit after a fetch; while the change is in ship with an approved Ship gate the application looks for it again, abandon the change if it does not come back",
};

/** Why a merged pull request does not fit its change. */
export type Misfit = keyof typeof MISFITS;

export const misfitProblem = (code: Misfit): ShipProblem => ({
  step: "record",
  code,
  message: MISFITS[code],
});

/** A refused record, naming the code and subject of every issue; issue messages are left out. */
export function recordRefused(
  code: string,
  issues: readonly Readonly<{ code: string; subject?: string }>[],
): ShipProblem {
  const named = issues.map((i) => (i.subject === undefined ? i.code : `${i.code} ${i.subject}`));
  const suffix = named.length === 0 ? "" : `: ${named.join(", ")}`;
  return { step: "record", code, message: `the merge could not be recorded (${code})${suffix}` };
}
