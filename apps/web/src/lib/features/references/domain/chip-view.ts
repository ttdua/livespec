import { forgeItemOf } from "@livespec/references";
import type { ForgeItemView, RefView } from "./views.ts";

export type ChipView = {
  title: string;
  /** Empty while the item is unresolved or missing; the chip then shows its reference kind. */
  kind: string;
  state?: string;
  marks: readonly ("changed" | "not found")[];
  path?: string;
  clickable: boolean;
};

/**
 * What a livespec chip shows: the current title and state, else its stored label. `trackVersion`
 * is false for chips the app builds itself (no stored version to compare), which never show `changed`.
 */
export function chipView(
  label: string,
  view: RefView | undefined,
  clickable: boolean,
  trackVersion = true,
): ChipView {
  if (view === undefined) return { title: label, kind: "", marks: [], clickable };
  if (view.status === "missing") {
    return { title: label, kind: "", marks: ["not found"], clickable };
  }
  return {
    title: view.title,
    kind: view.kind,
    state: view.state,
    marks: trackVersion && view.status === "changed" ? ["changed"] : [],
    ...(view.path === "" ? {} : { path: view.path }),
    clickable,
  };
}

export type ForgeChipView = {
  number: string;
  kindLabel: "issue" | "PR";
  title: string;
  /** `open`, `closed`, `merged`, `not found`, or empty while there is no copy. */
  state: string;
  href: string | undefined;
};

/** The forge item number of a reference id, or `undefined` when the id names no forge item. */
export function forgeNumber(id: string): number | undefined {
  return forgeItemOf({ kind: "issue", id, version: 1 })?.number;
}

/** A stored label `#<n> <title>` shows its title after the number. */
function titleOf(label: string, number: string): string {
  const prefix = `#${number} `;
  return label.startsWith(prefix) ? label.slice(prefix.length) : label;
}

export function forgeChipView(
  label: string,
  view: ForgeItemView | undefined,
  number: string,
  kind: "issue" | "pull-request",
): ForgeChipView {
  const base = { number: `#${number}`, kindLabel: kind === "issue" ? "issue" : "PR" } as const;
  if (view === undefined)
    return { ...base, title: titleOf(label, number), state: "", href: undefined };
  if (view.status === "known") {
    return { ...base, title: view.title, state: view.state, href: view.url };
  }
  const state = view.status === "missing" ? "not found" : "";
  return { ...base, title: titleOf(label, number), state, href: view.url };
}
