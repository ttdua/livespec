import type { ForgeItemRef } from "@livespec/references";

/** A livespec reference resolved for display; serialisable (remote payload). */
export type RefView =
  | {
      status: "current" | "changed";
      kind: string;
      title: string;
      path: string;
      state: string;
      open: boolean;
      referencedVersion: number;
      version: number;
    }
  | { status: "missing"; referencedVersion: number };

/** A forge reference resolved for display; `url` is always built from the project's repository. */
export type ForgeItemView =
  | {
      status: "known";
      number: number;
      kind: ForgeItemKind;
      title: string;
      state: string;
      url: string;
      due: boolean;
    }
  | {
      status: "missing" | "unread";
      number: number;
      kind: ForgeItemKind;
      url: string;
      due: boolean;
    };

export type ForgeItemKind = ForgeItemRef["kind"];
