import type { IssueCollector } from "./issues.ts";

export type DataBlock = Readonly<{ source: string; content: string }>;

const CLOSING_DATA = /<(\s*)\/(\s*)(data)/gi;

export function renderDataBlock(b: DataBlock): string {
  const content = b.content.replace(CLOSING_DATA, "<$1\\/$2$3");
  return `<data source="${b.source}">\n${content}\n</data>`;
}

export function checkDataBlock(c: IssueCollector, path: string, b: DataBlock): void {
  c.check(/^[a-z0-9-]+$/.test(b.source), path, "data source must match ^[a-z0-9-]+$");
}
