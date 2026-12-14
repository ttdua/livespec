/** Rounds to a fixed number of decimals (stored cuts use 3, the margin 2). */
export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
