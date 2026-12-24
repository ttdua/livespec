export type RowKey =
  | Readonly<{ kind: "step"; seq: number }>
  | Readonly<{ kind: "unit"; unitId: string; seq: number }>
  | Readonly<{ kind: "review"; reviewId: string }>
  | Readonly<{ kind: "request"; requestId: string }>;

export const stepKey = (seq: number): string => `s${seq}`;
/** `seq` is the one of the step's first receipt. */
export const unitStepKey = (unitId: string, seq: number): string => `u~${unitId}~${seq}`;
export const reviewKey = (reviewId: string): string => `v~${reviewId}`;
export const requestKey = (requestId: string): string => `q~${requestId}`;

const STEP = /^s([1-9]\d*)$/;
const UNIT = /^u~(.+)~([1-9]\d*)$/;
const ITEM = /^([vq])~(.+)$/;

/** Reads a row key back; `undefined` when malformed. */
export function parseRowKey(raw: string): RowKey | undefined {
  const step = STEP.exec(raw)?.[1];
  if (step !== undefined) return { kind: "step", seq: Number(step) };
  const [, unitId, seq] = UNIT.exec(raw) ?? [];
  if (unitId !== undefined && seq !== undefined) return { kind: "unit", unitId, seq: Number(seq) };
  const [, prefix, id] = ITEM.exec(raw) ?? [];
  if (prefix === undefined || id === undefined) return undefined;
  return prefix === "v" ? { kind: "review", reviewId: id } : { kind: "request", requestId: id };
}
