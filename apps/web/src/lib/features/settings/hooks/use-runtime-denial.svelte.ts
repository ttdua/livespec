import { setRuntimeDenial } from "../remote/project-settings.remote.ts";

export type DenialForm = ReturnType<typeof setRuntimeDenial.for>;

export interface RuntimeDenial {
  /** One form per reported server or tool, keyed `<agentId>:<kind>:<name>`. */
  row(agentId: string, kind: "server" | "tool", name: string): DenialForm;
  /** One form per denial that matches nothing reported; the role joins the key, the role is fixed. */
  unmatched(
    agentId: string,
    kind: "server" | "tool",
    name: string,
    role: string | null,
  ): DenialForm;
}

export function useRuntimeDenial(): RuntimeDenial {
  return {
    row: (agentId, kind, name) => setRuntimeDenial.for(`${agentId}:${kind}:${name}`),
    unmatched: (agentId, kind, name, role) =>
      setRuntimeDenial.for(`${agentId}:${kind}:${name}:${role ?? "all"}`),
  };
}
