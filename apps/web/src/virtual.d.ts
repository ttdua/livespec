declare module "virtual:livespec/remote-files" {
  /** Remote id (hash) → path of its `.remote.ts` file under `apps/web`; built by `remote-files-plugin.ts`. */
  const files: Readonly<Record<string, string>>;
  export default files;
}
