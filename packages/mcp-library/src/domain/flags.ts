const FORGE_PARTS: ReadonlySet<string> = new Set([
  "git",
  "github",
  "gh",
  "gitlab",
  "gitea",
  "forgejo",
  "codeberg",
  "bitbucket",
]);

export function isForgeName(name: string): boolean {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((part) => FORGE_PARTS.has(part));
}
