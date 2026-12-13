/** The decider list answers `""` when its policy kept the value without recording a decision. */
export const decisionIdOf = (recordId: string): string | null =>
  recordId === "" ? null : recordId;
