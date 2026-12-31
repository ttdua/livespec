import type { Brief, Finding } from "@livespec/shapings";

export type ReviewContentView =
  | Readonly<{
      kind: "brief";
      /** The brief in review, or the approved one. */
      brief: Brief;
      findings: readonly Finding[];
      /** The names of the existing changes the brief names; an unknown one is left out. */
      changeNames: Readonly<Record<string, string>>;
      /** The final names in brief order: previewed while open, created once approved, else none. */
      names: readonly string[];
      closed: boolean;
    }>
  /** A later brief replaced this one, so only the text stored with the review is left. */
  | Readonly<{ kind: "replaced"; briefing: readonly string[] }>;

export type ShapingReviewView = Readonly<{
  requestId: string;
  projectId: string;
  /** The version of the request the content was read with. */
  version: string;
  contentVersion: string;
  content: ReviewContentView;
}>;
