import { ScriptedAgentSession } from "@livespec/contracts/fakes";
import type { AcpAgentSessions } from "@livespec/session-pool/acp";

/** Agent sessions without a process: a turn starts with a delivered Input and ends on `finishTurn`. */
export type FixtureAgent = AcpAgentSessions & Pick<ScriptedAgentSession, "emit" | "finishTurn">;

/** `disposeAll` forgets every session, so an app composed later can resume the stored ones. */
export function createFixtureAgent(): FixtureAgent {
  let scripted = new ScriptedAgentSession();
  return {
    create: (request) => scripted.create(request),
    resume: (request) => scripted.resume(request),
    deliver: (id, input) => scripted.deliver(id, input),
    setEffort: (id, effort) => scripted.setEffort(id, effort),
    interrupt: (id) => scripted.interrupt(id),
    close: (id) => scripted.close(id),
    state: (id) => scripted.state(id),
    subscribe: (id, listener) => scripted.subscribe(id, listener),
    emit: (id, update) => scripted.emit(id, update),
    finishTurn: (id, usage) => scripted.finishTurn(id, usage),
    async disposeAll() {
      scripted = new ScriptedAgentSession();
    },
  };
}
