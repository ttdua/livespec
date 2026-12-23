import { OUTPUT_TAIL_BYTES } from "@livespec/contracts";
import type { Receipt, UnitView, VerifyResult } from "@livespec/units";
import { listBlock, textBlock } from "./detail-blocks.ts";
import { shortSha } from "./row-parts.ts";
import type { DetailBlock } from "./types.ts";
import { finishOf } from "./unit-lines.ts";

/** A cut tail starts at a whole character, so it can be up to 3 bytes under the limit. */
const CUT_FROM_BYTES = OUTPUT_TAIL_BYTES - 3;

function runResult(run: VerifyResult): string {
  if (run.outcome === "cannot-run") {
    return run.reason === undefined ? "could not run" : `could not run: ${run.reason}`;
  }
  return typeof run.exitCode === "number" ? `failed with exit code ${run.exitCode}` : "failed";
}

function failedRun(subject: string, run: VerifyResult): readonly DetailBlock[] {
  const text = run.outputTail;
  const cut = new TextEncoder().encode(text).length >= CUT_FROM_BYTES;
  return [
    textBlock(`${subject} ${runResult(run)}`),
    ...(text === "" ? [] : [{ kind: "output", text, cut } as const]),
  ];
}

/** Why the finish is red: the unit's run, the merge, or the run on the change branch. */
function redReport({ run, merge, changeRun }: Receipt): readonly DetailBlock[] {
  if (run.outcome !== "green") return failedRun("Verify of the unit", run);
  if (merge !== undefined && "conflict" in merge) {
    return [textBlock("Merge conflict"), ...listBlock(merge.conflict)];
  }
  return changeRun === undefined
    ? [textBlock("The unit was not merged")]
    : failedRun("Verify on the change branch", changeRun);
}

/** The result of the work begun by `start`; empty until it finished. */
export function receiptReport(unit: UnitView, start: Receipt): readonly DetailBlock[] {
  const finish = finishOf(unit, start);
  if (finish === undefined) return [];
  if (finish.outcome === "red") return redReport(finish);
  const { merge } = finish;
  return [
    textBlock(
      merge !== undefined && "sha" in merge
        ? `Verify passed, merged as ${shortSha(merge.sha)}`
        : "Verify passed",
    ),
  ];
}
