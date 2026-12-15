const BASE_TITLE = "livespec";
const COUNT_PREFIX = /^\(\d+\) /;

/** Title with a `(<n>) ` prefix while `count > 0`; strips any earlier prefix; empty base becomes `livespec`. */
export function badgedTitle(base: string, count: number): string {
  const plain = base.replace(COUNT_PREFIX, "") || BASE_TITLE;
  return count > 0 ? `(${count}) ${plain}` : plain;
}
