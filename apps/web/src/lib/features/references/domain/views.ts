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
      status: "open";
      number: number;
      kind: ForgeItemKind;
      title: string;
      state: string;
      url: string;
    }
  | { status: "not-open" | "unavailable"; number: number; kind: ForgeItemKind; url: string };

export type ForgeItemKind = "issue" | "pull-request";
