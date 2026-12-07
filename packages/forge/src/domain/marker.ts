import type { ForgeAccount } from "./account.ts";

export function markerLine(c: Pick<ForgeAccount, "user">): string {
  return `🤖 Written by the livespec agent on behalf of @${c.user}.`;
}
