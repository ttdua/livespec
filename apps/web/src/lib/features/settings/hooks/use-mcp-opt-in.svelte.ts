import { setMcpOptIn } from "../remote/project-settings.remote.ts";

export type OptInForm = ReturnType<typeof setMcpOptIn.for>;

export interface McpOptIn {
  /** One form per project and server row. */
  row(name: string): OptInForm;
}

export function useMcpOptIn(projectId: () => string): McpOptIn {
  return { row: (name) => setMcpOptIn.for(`${projectId()}:${name}`) };
}
