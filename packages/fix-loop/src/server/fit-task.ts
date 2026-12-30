import {
  renderImplementerTask,
  taskContent,
  type ImplementerTask,
  type TaskContent,
} from "./task-text.ts";

/** Longest implementer task, in characters of the rendered packet. */
export const MAX_TASK_CHARS = 100_000;

/** One cut: `apply` keeps `keep` of the `size` it can keep; at `size` it changes nothing. */
type Cut = {
  readonly size: (c: TaskContent) => number;
  readonly apply: (c: TaskContent, keep: number) => TaskContent;
};

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;

/** At most `length` characters from the start of `text`, never half of a surrogate pair. */
const headOf = (text: string, length: number): string =>
  text.slice(0, isHighSurrogate(text.charCodeAt(length - 1)) ? length - 1 : length);

/** At most `length` characters from the end of `text`, never half of a surrogate pair. */
function tailOf(text: string, length: number): string {
  const start = text.length - length;
  return text.slice(isHighSurrogate(text.charCodeAt(start - 1)) ? start + 1 : start);
}

const stating = (c: TaskContent, what: string): TaskContent => ({
  ...c,
  leftOut: [...c.leftOut, what],
});

const earlierReports: Cut = {
  size: (c) => c.attempts.length,
  apply: (c, keep) => {
    const dropped = c.attempts.length - keep;
    if (dropped === 0) return c;
    const rounds = [...new Set(c.attempts.slice(0, dropped).map((a) => a.round))];
    const noun = rounds.length === 1 ? "round" : "rounds";
    return stating(
      { ...c, attempts: c.attempts.slice(dropped) },
      `reports of ${noun} ${rounds.join(", ")}`,
    );
  },
};

const findingTexts: Cut = {
  size: (c) => c.findings.reduce((longest, f) => Math.max(longest, f.detail.length), 0),
  apply: (c, keep) => {
    if (c.findings.every((f) => f.detail.length <= keep)) return c;
    const findings = c.findings.map((f) => ({ head: f.head, detail: headOf(f.detail, keep) }));
    return stating({ ...c, findings }, "finding texts shortened");
  },
};

/** A cut of one text block, which is dropped when nothing of it is kept. */
function textCut(
  field: "failure" | "files" | "verify" | "requirements",
  shorten: (text: string, length: number) => string,
  what: string,
): Cut {
  return {
    size: (c) => c[field]?.length ?? 0,
    apply: (c, keep) => {
      const text = c[field];
      if (text === undefined || text.length <= keep) return c;
      return stating({ ...c, [field]: keep === 0 ? undefined : shorten(text, keep) }, what);
    },
  };
}

const phaseSections: Cut = {
  size: (c) => (c.phase === undefined ? 0 : 1),
  apply: (c, keep) => {
    const { phase, ...rest } = c;
    return phase === undefined || keep === 1 ? c : stating(rest, "phase notes cut");
  },
};

const lastFindings: Cut = {
  size: (c) => c.findings.length,
  apply: (c, keep) => {
    const dropped = c.findings.length - keep;
    if (dropped === 0) return c;
    const noun = dropped === 1 ? "finding" : "findings";
    return stating(
      { ...c, findings: c.findings.slice(0, keep) },
      `the last ${dropped} open ${noun}`,
    );
  },
};

/** In the order in which they are applied. */
const CUTS: readonly Cut[] = [
  earlierReports,
  findingTexts,
  textCut("failure", tailOf, "failure output cut"),
  phaseSections,
  textCut("files", headOf, "files cut"),
  textCut("verify", headOf, "Verify command cut"),
  textCut("requirements", headOf, "requirements cut"),
  lastFindings,
];

const fits = (c: TaskContent): boolean => renderImplementerTask(c).length <= MAX_TASK_CHARS;

/**
 * `content` with `cut` applied as little as makes it fit, or fully when that is not enough.
 * `content` must not fit.
 */
function applyCut(content: TaskContent, cut: Cut): TaskContent {
  const none = cut.apply(content, 0);
  if (!fits(none)) return none;
  let fitting = 0;
  let tooMany = cut.size(content);
  while (tooMany - fitting > 1) {
    const middle = Math.floor((fitting + tooMany) / 2);
    if (fits(cut.apply(content, middle))) fitting = middle;
    else tooMany = middle;
  }
  return cut.apply(content, fitting);
}

/** The task packet of one round of a unit, cut to `MAX_TASK_CHARS` and stating what was cut. */
export function fitTask(task: ImplementerTask): string {
  let content = taskContent(task);
  for (const cut of CUTS) {
    if (fits(content)) break;
    content = applyCut(content, cut);
  }
  return renderImplementerTask(content);
}
