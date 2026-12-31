import { idOf } from "@livespec/contracts";
import type { Brief, ProposedChange } from "@livespec/shapings";

export const LOGIN = idOf("change", "change_login");

export const proposed = (base: string, over: Partial<ProposedChange> = {}): ProposedChange => ({
  base,
  intent: `Intent of ${base}`,
  scope: "api",
  outOfScope: "ui",
  affected: [],
  constraints: [],
  openQuestions: [],
  priority: "normal",
  dependsOn: [],
  tags: [],
  covers: [],
  ...over,
});

export const brief: Brief = {
  decisions: ["keep the default at 100"],
  changes: [proposed("rate-limit"), proposed("per-ip-cap", { dependsOn: [{ proposed: 0 }] })],
  amendments: [{ changeId: LOGIN, note: "also cover #12", covers: [12] }],
};

export const noChange: Brief = {
  decisions: [],
  changes: [],
  amendments: [],
  noChangeReason: "already fixed by add-login",
};

export const own = brief.changes.map(({ base, priority, dependsOn }) => ({
  base,
  priority,
  dependsOn,
}));
