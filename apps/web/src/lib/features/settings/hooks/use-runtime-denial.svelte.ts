import { setRuntimeDenial } from "../remote/project-settings.remote.ts";

export type DenialForm = ReturnType<typeof setRuntimeDenial.for>;

export interface RuntimeDenial {
  /** One form per project and reported server or tool. */
  row(agentId: string, kind: "server" | "tool", name: string): DenialForm;
  /** One form per denial that matches nothing reported; the role joins the key, the role is fixed. */
  unmatched(
    agentId: string,
    kind: "server" | "tool",
    name: string,
    role: string | null,
  ): DenialForm;
}

export function useRuntimeDenial(projectId: () => string): RuntimeDenial {
  const key = (agentId: string, kind: "server" | "tool", name: string) =>
    `${projectId()}:${agentId}:${kind}:${name}`;
  return {
    row: (agentId, kind, name) => setRuntimeDenial.for(key(agentId, kind, name)),
    unmatched: (agentId, kind, name, role) =>
      setRuntimeDenial.for(`${key(agentId, kind, name)}:${role ?? "all"}`),
  };
}
