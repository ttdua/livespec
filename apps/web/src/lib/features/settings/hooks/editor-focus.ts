import { tick } from "svelte";
import type { Attachment } from "svelte/attachments";

type Focusable = Pick<HTMLElement, "isConnected" | "focus">;

/** Focuses `trigger`, or `fallback` when `trigger` has left the page. */
export function returnFocus(trigger: Focusable | undefined, fallback: Focusable | undefined): void {
  const next = trigger?.isConnected === true ? trigger : fallback;
  next?.focus();
}

/** Where the focus was when a form is about to be remounted. */
export type Focused = {
  readonly inForm: boolean;
  /** The `name` of the focused control, if it has one. */
  readonly name: string | null;
  /** Whether nothing holds the focus, as after the pressed button was disabled. */
  readonly lost: boolean;
};

/** The control of the new form to focus, or `null` to leave the focus where it is. */
export function selectorAfterRemount({ inForm, name, lost }: Focused): string | null {
  if (inForm && name !== null) return `[name="${name}"]`;
  return inForm || lost ? "[type=submit]" : null;
}

const FIRST_CONTROL = "input:not([type=hidden]):not([readonly]), select, textarea";

export interface EditorFocus {
  /** Brings a newly opened form into view and focuses its first control. */
  readonly reveal: Attachment<HTMLElement>;
  /** Marks the element that takes the focus when the opening control is gone. */
  readonly fallback: Attachment<HTMLElement>;
  /** Remembers the control that opened the form. */
  opened(trigger: HTMLElement): void;
  /** After the form left the page, gives the focus back. */
  closed(): void;
}

/** The focus handling of an edit form that a section opens below its list. */
export function createEditorFocus(): EditorFocus {
  let trigger: HTMLElement | undefined;
  let heading: HTMLElement | undefined;
  return {
    reveal: (node) => {
      node.scrollIntoView({ block: "nearest" });
      node.querySelector<HTMLElement>(FIRST_CONTROL)?.focus();
    },
    fallback: (node) => {
      heading = node;
    },
    opened: (node) => {
      trigger = node;
    },
    closed: () => void tick().then(() => returnFocus(trigger, heading)),
  };
}
