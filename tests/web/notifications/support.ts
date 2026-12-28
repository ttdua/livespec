import { idOf } from "@livespec/contracts";
import type { WaitingRequest } from "../../../apps/web/src/lib/features/notifications/server/ports.ts";

export const p = idOf("project", "p");

export const row = (id: string): WaitingRequest => ({ id: idOf("request", id) });
