import { setMcpOptIn } from "../remote/project-settings.remote.ts";

export type OptInForm = ReturnType<typeof setMcpOptIn.for>;

export interface McpOptIn {
  /** One form per server row. */
  row(name: string): OptInForm;
}

export function useMcpOptIn(): McpOptIn {
  return { row: (name) => setMcpOptIn.for(name) };
}
