import type { ProjectId, RequestId } from "@livespec/contracts";

/** A request that waits for the user's answer, as the notifications show it. */
export type WaitingRequest = Readonly<{
  id: RequestId;
  round: number;
  ask: string;
  whyNow: string;
}>;

export interface WaitingRequests {
  list(projectId: ProjectId): Promise<readonly WaitingRequest[]>;
}

export type DesktopNotification = Readonly<{
  title: string;
  body: string;
  url: string;
  kind: "request" | "system-problem";
  id: string;
}>;

/** Fire and forget; never throws. */
export interface DesktopNotifier {
  notify(n: DesktopNotification): void;
}
