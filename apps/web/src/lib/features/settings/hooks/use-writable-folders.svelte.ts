import { setWritableFolders } from "../remote/project-settings.remote.ts";

export type WritableFoldersForm = ReturnType<typeof setWritableFolders.for>;

export interface WritableFolders {
  /** The form of the current project, so text and issues do not carry over to another one. */
  readonly form: WritableFoldersForm;
}

export function useWritableFolders(projectId: () => string): WritableFolders {
  return {
    get form() {
      return setWritableFolders.for(projectId());
    },
  };
}
