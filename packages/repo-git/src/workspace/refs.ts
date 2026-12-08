export type RepoRef = { readonly root: string; readonly owner: string; readonly repo: string };
export type ChangeRef = RepoRef & { readonly change: string };
export type UnitRef = ChangeRef & { readonly unit: string };
export type ProjectClone = {
  readonly path: string;
  readonly head: string;
  readonly reused: boolean;
};
